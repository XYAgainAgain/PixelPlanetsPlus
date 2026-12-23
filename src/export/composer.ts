import { exportGif } from './gif'
import { createBackdropRasterizer } from './backdrop'
import {
    alphaBounds,
    bodyFrameSize,
    canonicalFrameSize,
    fitCanvasToArt,
    nudgeNormalizedCenter,
    placeBody,
    snapLight,
    type ArtBox,
} from './layout'
import {
    applyChromaticAberration,
    chromaticAberrationOffset,
    chromaticAberrationSetting,
    effectiveChromaticAberration,
    hasNoncanonicalChromaticAberration,
    isChromaticAberration,
    withChromaticAberration,
} from './effects'
import { stillPhaseAt, stillSpan, stillTurn, type FrameTiming } from '../tsl/registry'
import { LIGHT_REACH, SCENE_RANGES, type DitherMode, type PlanetKnobs } from '../tsl/settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../tsl/values'
import { openingZoom } from './openingZoom'
import { exportCompositePng } from './png'
import { exportCompositeSvg } from './svg'
import {
    BROWSER_STILL_LIMIT, BROWSER_STILL_LIMIT_REASON, isCompositeStill, isRingRefusal,
    compositePreviewSide, preflightRenderRequest, previewRefusal, proposeFit, type PreflightLimits,
} from './preflight'
import { MAX_EXPORT_DIMENSION, MAX_EXPORT_PIXELS, validateSceneRecipe } from './recipe'
import { scanStillArt } from './still'
import { exportTileSide } from './tiles'
import { bodyLocalToLightUv, createExportSession, lightUvToBodyLocal, type ExportFrame } from './runtime'
import { ditherModeOf, lightsOf, sameLights, withDither, withLights } from './sceneLook'
import { exportScenePackage } from './scenePackage'
import { exportPngSequence } from './sequence'
import { exportSpritesheet } from './spritesheet'
import { GIF_MAX_FRAMES_PER_SECOND, animationTiming, loopsSeamlessly, playableGifTiming, playedLoops, timingProblem } from './timing'
import { acquireExportSaveTarget, discardSaveTarget, saveExportFile, type ExportSaveTarget } from './download'
import type { AnimatedExportRunOptions } from './animated'
import { exportExtension, exportFilename, exportMediaType } from './filenames'
import type { ExportFile, ExportRunner } from './contract'
import type { GpuHost } from '../gpu'
import { inkOn, parseHex } from '../ui/color'
import type { PickRequest } from '../ui/colorPicker'
import { setDescribed } from '../ui/dom'
import { setAvailable } from '../ui/hint'
import { refreshSlider } from '../ui/slider'
import { paintSwatch } from '../ui/swatch'
import type { BackdropBaseV2, BackdropV2, ExportFormat, ExportScale, PlaybackDirection, RenderProgress, RenderRequest, SceneRecipeV3, Vec2 } from './types'

// SVG is the still composer with a vector download, so it runs as 'png' inside
export type ComposerFormat = 'png' | 'svg' | 'gif' | 'spritesheet'
type DragKind = 'body' | 'light'

// Preview pixels
interface PreviewGeometry {
    left: number
    top: number
    sizeX: number
    sizeY: number
    scaleX: number
    artCenter: Vec2
    artSize: Vec2
    lights: readonly Vec2[]
}

export interface ComposerOptions {
    viewSize: (type: PlanetTypeId, pixels: number, knobs?: PlanetKnobs) => { width: number, height: number }
    gpu: GpuHost
    currentRecipe: () => SceneRecipeV3
    liveChromaticAberration: () => boolean
    // The light list holds still while the composer is open, so an index is enough
    isLightLocked: (index: number) => boolean
    pickColor: (trigger: HTMLElement, request: PickRequest) => void
    // Returns the value the live control accepted
    setPixels: (pixels: number) => number
    // The live Pixels card's lock holds the composer's Pixels too
    pixelsLocked: () => boolean
    onRecipeChange: (recipe: SceneRecipeV3, finished: boolean) => void
    onClose: (recipe: SceneRecipeV3, changed: boolean) => void
}

export interface SceneComposer {
    open: (format: ComposerFormat) => void
    close: () => void
    recipe: () => SceneRecipeV3
    resetPreview: () => void
}

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const element = document.getElementById(id)
    if (!element) throw new Error(`missing #${id}`)
    return element as T
}

const trimmed = (value: number): string => String(Number(value.toFixed(4)))

const setHidden = (element: HTMLElement, hidden: boolean): void => { element.hidden = hidden }
const SNAP_DISTANCE = 6
// Centers travel at four decimals
const isCentered = (value: number): boolean => Math.abs(value - 0.5) < 5e-5
// Star placement follows the raster, so animated previews rasterize the frozen backdrop at frame size up to this edge, like the exporter
const FROZEN_BACKDROP_PREVIEW_LIMIT = 2048
// Canonical frames this wide or wider release the preview, which preflight does not count
const PREVIEW_RELEASE_SIDE = 1024
const holdsBeamBake = (type: PlanetTypeId): boolean => {
    const values: PlanetValues = PLANETS[type]
    return values.beamBake !== undefined
}
// CSS px
const RING_GRAB_BAND = 10
// CSS px; matches the badge in app.css
const BADGE_SIZE = 24
// CSS px; a wider planet can be grabbed beside its badge
const SMALL_PLANET = 72
const PLANET_MOVE_FIELDS = ['export-body-x', 'export-body-y']
// Only planet moves hold the suns; these release them
const SUN_RELEASE_FIELDS = ['export-width', 'export-height', 'export-pixels', 'export-scale']
const TRANSPARENT: BackdropV2 = { base: { kind: 'transparent' }, stars: null }
const LIGHT_RANGE = SCENE_RANGES.lightPosition[1]
const snapBodyLocalLight = (light: Vec2): Vec2 => snapLight(lightUvToBodyLocal(bodyLocalToLightUv(light)))
const sameLighting = (a: SceneRecipeV3, b: SceneRecipeV3): boolean => sameLights(lightsOf(a), lightsOf(b))
const previewBackdrop = async (context: CanvasRenderingContext2D, recipe: SceneRecipeV3): Promise<void> => {
    const { width, height } = context.canvas
    const pixels = (await createBackdropRasterizer(recipe.backdrop, width, height)).renderBand(0, height)
    context.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
}

// Only plain messages reach the panel; technical text sits on error.cause
const visitorMessage = (error: unknown, fallback: string): string => {
    const message = error instanceof Error ? error.message : ''
    return message && !(error instanceof Error && 'details' in error) ? message : fallback
}

const fileSize = (bytes: number): string =>
    bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

const svgReady = (file: ExportFile): string => `The SVG is ready (${fileSize(file.data.size)}). Press Save SVG to save it.`

const ownsArrayBuffer = (pixels: Uint8ClampedArray): pixels is Uint8ClampedArray<ArrayBuffer> => pixels.buffer instanceof ArrayBuffer

const frameCanvas = (frame: ExportFrame): HTMLCanvasElement => {
    const canvas = document.createElement('canvas')
    canvas.width = frame.width
    canvas.height = frame.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D is unavailable.')
    const pixels = ownsArrayBuffer(frame.pixels) ? frame.pixels : new Uint8ClampedArray(frame.pixels)
    context.putImageData(new ImageData(pixels, frame.width, frame.height), 0, 0)
    return canvas
}

export const createSceneComposer = (options: ComposerOptions): SceneComposer => {
    const workspace = $('export-workspace')
    const canvas = $<HTMLCanvasElement>('export-preview')
    const bodyHandle = $<HTMLButtonElement>('export-body-handle')
    const lightHandles = ['export-light-handle', 'export-light-handle-2', 'export-light-handle-3'].map((id) => $<HTMLButtonElement>(id))
    const form = $<HTMLFormElement>('export-form')
    const footer = $('export-footer')
    const sliders = [...form.querySelectorAll<HTMLInputElement>('.ui-slider > input')]
    const matteInput = $<HTMLInputElement>('export-matte-color')
    const matteSwatch = $<HTMLButtonElement>('export-matte-swatch')
    const errorOutput = $('export-error')
    const admissionOutput = $('export-admission-message')
    const statusOutput = $('export-status')
    const progressWrap = $('export-progress-wrap')
    const progress = $<HTMLProgressElement>('export-progress')
    const progressValue = $('export-progress-value')
    const progressLabel = $('export-progress-label')
    const download = $<HTMLButtonElement>('export-download')
    const cancel = $<HTMLButtonElement>('export-cancel')
    const scaleSelect = $<HTMLSelectElement>('export-scale')
    const pixelsInput = $<HTMLInputElement>('export-pixels')
    const fpsNote = $('export-fps-note')
    const fpsNoteText = fpsNote.textContent ?? ''
    const showFpsNote = (shown: boolean, newDuration = ''): void => {
        fpsNote.textContent = newDuration ? `${fpsNoteText} Its duration is now ${newDuration} s.` : fpsNoteText
        setHidden(fpsNote, !shown)
        setDescribed($('export-fps'), 'export-fps-note', shown)
    }
    const formatButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#export-formats > button'))
    let state = validateSceneRecipe(options.currentRecipe())
    let format: Exclude<ComposerFormat, 'svg'> = 'png'
    let vector = false
    let previewTimer = 0
    let previewGeneration = 0
    let previewWork = Promise.resolve()
    let previewController: AbortController | null = null
    let previewSession: Awaited<ReturnType<typeof createExportSession>> | null = null
    let previewStructure = ''
    let previewBody: HTMLCanvasElement | null = null
    let previewHeld = false
    let previewBackdropCanvas: HTMLCanvasElement | null = null
    let previewBackdropKey = ''
    let previewArt: { key: string, cells: number, box: ArtBox | null, exact: boolean } | null = null
    let fitPending = false
    let relightQueued = false
    let relightWanted = false
    let changedSinceOpen = false
    let controller: AbortController | null = null
    // Counts openings; a canceled export stays silent in the next one
    let visit = 0
    let requestCounter = 0
    let errorSource: 'preview' | 'export' | null = null
    let preparedSvg: { key: string, visit: number, file: ExportFile } | null = null
    let drag: {
        kind: DragKind
        lightIndex: number
        pointerId: number
        target: HTMLElement
        startClient: Vec2
        startRecipe: SceneRecipeV3
        priorSuns: readonly Vec2[] | null
        startSuns: readonly Vec2[] | null
        moved: boolean
    } | null = null
    /* Per light, 0–1 of the previewed frame, anchored by the first planet or light move; recipes keep only the clamped body-local positions. */
    let suns: readonly Vec2[] | null = null
    // CSS px; 2.5rem until the first placement measures it
    let lightHandleSize = 40
    const chromaticInput = $<HTMLInputElement>('export-chromatic-aberration')
    const ditherInput = $<HTMLSelectElement>('export-dither')
    const chromaticNote = $('export-chromatic-aberration-note')
    const smallImageNote = chromaticNote.textContent ?? ''

    // Preview and export share one alert, so a preview refresh must not clear an export failure.
    const showError = (message: string, source: 'preview' | 'export'): void => {
        errorSource = source
        errorOutput.textContent = message
        setHidden(errorOutput, false)
    }
    const clearError = (source: 'preview' | 'export'): void => {
        if (errorSource !== source) return
        errorSource = null
        setHidden(errorOutput, true)
    }

    // Animated formats keep a zoom apart from PNG's: the file is as big as its zoomed frame
    const zoomOf = ({ export: settings }: SceneRecipeV3): ExportScale => format === 'png' ? settings.scale : settings.animationScale ?? 1
    const withZoom = ({ animationScale, zoomPicked: _picked, ...settings }: SceneRecipeV3['export'], zoom: ExportScale): SceneRecipeV3['export'] => {
        const animated = format === 'png' ? animationScale ?? 1 : zoom
        return {
            ...settings, scale: format === 'png' ? zoom : settings.scale,
            ...(zoomPicked && { zoomPicked: true }), ...(animated !== 1 && { animationScale: animated }),
        }
    }
    let zoomPicked = false
    // The slider covers one turn; the recipe's phase keeps the whole turns
    const stillPhaseFromSlider = (): number => {
        const span = stillSpan(state.celestialType)
        return stillPhaseAt(stillTurn(state.body.phase, span).turn, numberValue('export-phase'), span)
    }
    const canvasFromControls = (): { width: number, height: number } => ({ width: integerValue('export-width', 1), height: integerValue('export-height', 1) })
    // The recipe keeps the still's phase in every format; animated formats preview at the preview phase.
    const shownPhase = (recipe: SceneRecipeV3): number => format === 'png' ? recipe.body.phase : numberValue('export-preview-phase')
    const followZoom = (): void => {
        if (zoomPicked) return
        const next = openingZoom(state.celestialType, pixelsFromControls(), canvasFromControls(), state.knobs)
        state = { ...state, export: { ...state.export, scale: next } }
        if (format === 'png') scaleSelect.value = String(next)
    }
    const setCanvasFields = (size: string): void => {
        const [width, height] = size.split('x')
        $<HTMLInputElement>('export-width').value = width!
        $<HTMLInputElement>('export-height').value = height!
    }

    const pixelsFromControls = (): number => Math.max(12, Math.min(2048, integerValue('export-pixels', 12)))
    const backdropFromControls = (): BackdropV2 => {
        const kind = $<HTMLSelectElement>('export-background').value
        const base: BackdropBaseV2 = kind === 'solid' ? { kind, color: matteInput.value }
            : kind === 'gradient' ? { kind, phase: numberValue('export-gradient-phase') }
                : { kind: 'transparent' }
        return {
            base,
            stars: $<HTMLInputElement>('export-stars').checked ? {
                seed: integerValue('export-background-seed', 0),
                density: numberValue('export-star-density'),
                brightness: numberValue('export-star-brightness'),
                starScale: numberValue('export-star-scale'),
                specialStarMix: numberValue('export-special-stars'),
            } : null,
        }
    }

    const canvasFitsRecipe = ({ width, height }: SceneRecipeV3['canvas']): boolean =>
        width * height <= MAX_EXPORT_PIXELS && Math.max(width, height) <= MAX_EXPORT_DIMENSION

    const canvasDeviceRefusal = 'That size is too big for this device. Try a smaller canvas or a lower scale.'
    const recipeFromControls = (canvas = canvasFromControls()): SceneRecipeV3 => {
        if (!canvasFitsRecipe(canvas)) throw new RangeError(isCompositeStill(selectedExportFormat())
            ? BROWSER_STILL_LIMIT_REASON : canvasDeviceRefusal)
        const framesPerSecond = format === 'gif' ? Math.min(GIF_MAX_FRAMES_PER_SECOND, integerValue('export-fps', 1)) : state.export.framesPerSecond
        return facingSuns(withDither(validateSceneRecipe({
            ...state,
            // A disabled box shows "off" without erasing the choice
            effects: chromaticInput.disabled ? state.effects : withChromaticAberration(state.effects, chromaticInput.checked),
            pixels: pixelsFromControls(),
            canvas,
            body: {
                ...state.body,
                center: [numberValue('export-body-x'), numberValue('export-body-y')],
                phase: stillPhaseFromSlider(),
            },
            backdrop: backdropFromControls(),
            export: {
                ...withZoom(state.export, Number(scaleSelect.value) as ExportScale),
                frameCount: format === 'gif'
                    ? Math.max(1, Math.round(framesPerSecond * numberValue('export-duration')))
                    : integerValue('export-frames', 1),
                columns: integerValue('export-columns', 1),
                margin: integerValue('export-margin', 0),
                startPhase: numberValue('export-start-phase'),
                endPhase: numberValue('export-end-phase'),
                direction: $<HTMLSelectElement>('export-direction').value,
                framesPerSecond,
            },
        }), ditherInput.value as DitherMode))
    }

    const recipeForFit = (): SceneRecipeV3 => {
        const canvas = canvasFromControls()
        return recipeFromControls(canvasFitsRecipe(canvas) ? canvas : state.canvas)
    }

    const exportRecipe = (recipe: SceneRecipeV3): SceneRecipeV3 =>
        format !== 'png' && $<HTMLSelectElement>('export-animation-background').value === 'transparent'
            ? { ...recipe, backdrop: TRANSPARENT }
            : recipe

    const updateBackdropVisibility = (): void => {
        const base = $<HTMLSelectElement>('export-background').value
        setHidden($('export-backdrop-controls'), format !== 'png' && $<HTMLSelectElement>('export-animation-background').value === 'transparent')
        setHidden($('export-matte-field'), base !== 'solid')
        setHidden($('export-gradient-field'), base !== 'gradient')
        setHidden($('export-star-settings'), !$<HTMLInputElement>('export-stars').checked)
    }

    const updateLoopWarning = (): void => {
        const direction = $<HTMLSelectElement>('export-direction').value as PlaybackDirection
        const seamless = loopsSeamlessly(numberValue('export-start-phase'), numberValue('export-end-phase'), direction)
        setHidden($('export-loop-warning'), seamless)
        for (const id of ['export-start-phase', 'export-end-phase']) setDescribed($(id), 'export-loop-warning', !seamless)
    }

    const showRingNote = (recipe: SceneRecipeV3): void => {
        const note = $('export-ring-note')
        const loops = format === 'png' ? 1 : playedLoops(recipe)
        const { frameCount, framesPerSecond } = recipe.export
        const longer = format === 'gif'
            ? `plays for ${trimmed(loops * frameCount / framesPerSecond)} seconds` : `has ${loops * frameCount} frames, ${(loops - 1) * frameCount} more than you set`
        const text = loops === 1 ? '' : `A ring turns too slowly to move in one planet turn, so this export runs for ${loops} turns and ${longer}. Speed the ring up in the Orbit tab to shorten it.`
        if (note.textContent !== text) note.textContent = text
        setHidden(note, loops === 1)
    }

    const showValues = (): void => {
        for (const slider of sliders) {
            const text = slider.valueAsNumber.toFixed(2)
            $(`${slider.id}-value`).textContent = text
            slider.setAttribute('aria-valuetext', text)
            refreshSlider(slider)
        }
        paintSwatch(matteSwatch, 'Backdrop color', matteInput.value)
    }

    const syncBodyFields = (recipe: SceneRecipeV3): void => {
        $<HTMLInputElement>('export-body-x').value = trimmed(recipe.body.center[0])
        $<HTMLInputElement>('export-body-y').value = trimmed(recipe.body.center[1])
    }

    const sizePreset = $<HTMLSelectElement>('export-size-preset')
    const presetSize = (preset: string): string => {
        if (preset !== 'viewport') return preset
        const { width, height } = options.viewSize(state.celestialType, pixelsFromControls(), state.knobs)
        return `${width}x${height}`
    }
    // Keeps the chosen name when two presets share a size
    const syncSizePreset = (): void => {
        const size = `${$<HTMLInputElement>('export-width').value}x${$<HTMLInputElement>('export-height').value}`
        const names = [sizePreset.value, ...Array.from(sizePreset.options, (option) => option.value)]
        sizePreset.value = names.find((name) => presetSize(name) === size) ?? 'custom'
    }

    const seedLook = (recipe: SceneRecipeV3): SceneRecipeV3 => recipe.effects.some(isChromaticAberration)
        ? recipe
        : { ...recipe, effects: withChromaticAberration(recipe.effects, options.liveChromaticAberration()) }

    const outputWidth = (recipe: SceneRecipeV3): number => format === 'png'
        ? recipe.canvas.width
        : bodyFrameSize(recipe.celestialType, recipe.pixels, zoomOf(recipe), recipe.knobs)

    const syncLookControls = (recipe: SceneRecipeV3): void => {
        ditherInput.value = ditherModeOf(recipe)
        // A noncanonical entry is foreign data: leave the box off rather than rewrite it
        const foreign = hasNoncanonicalChromaticAberration(recipe.effects)
        const available = !foreign && chromaticAberrationOffset(outputWidth(recipe)) >= 1
        chromaticInput.checked = available && chromaticAberrationSetting(recipe.effects) === true
        chromaticNote.textContent = foreign ? 'This link carries a chromatic aberration setting this version cannot apply, so it is kept as is.' : smallImageNote
        setAvailable(chromaticInput, chromaticNote, available)
    }

    const gifFields = (recipe: SceneRecipeV3): { fps: string, duration: string } => {
        const gif = playableGifTiming(recipe.export.frameCount, recipe.export.framesPerSecond, recipe.export.direction)
        return { fps: String(gif.framesPerSecond), duration: trimmed(gif.frameCount / gif.framesPerSecond) }
    }

    // The last valid recipe's value, so a blank field never reads as 0
    const fieldValue = (id: string): string | null => {
        switch (id) {
            case 'export-pixels': return String(state.pixels)
            case 'export-width': return String(state.canvas.width)
            case 'export-height': return String(state.canvas.height)
            case 'export-body-x': return trimmed(state.body.center[0])
            case 'export-body-y': return trimmed(state.body.center[1])
            case 'export-start-phase': return String(state.export.startPhase)
            case 'export-end-phase': return String(state.export.endPhase)
            case 'export-fps': return gifFields(state).fps
            case 'export-duration': return gifFields(state).duration
            case 'export-frames': return String(state.export.frameCount)
            case 'export-columns': return String(state.export.columns)
            case 'export-margin': return String(state.export.margin)
            case 'export-background-seed': return String(state.backdrop.stars?.seed ?? state.seed)
            default: return null
        }
    }
    const isBlankField = (target: EventTarget | null): target is HTMLInputElement =>
        target instanceof HTMLInputElement && target.value.trim() === '' && fieldValue(target.id) !== null
    function numberValue(id: string): number {
        const { value } = $<HTMLInputElement>(id)
        const fallback = value.trim() === '' ? fieldValue(id) : null
        return Number(fallback ?? value)
    }
    function integerValue(id: string, minimum: number): number {
        return Math.max(minimum, Math.round(numberValue(id)))
    }

    const syncControls = (): void => {
        pixelsInput.value = String(state.pixels)
        pixelsInput.disabled = options.pixelsLocked()
        $<HTMLInputElement>('export-width').value = String(state.canvas.width)
        $<HTMLInputElement>('export-height').value = String(state.canvas.height)
        syncSizePreset()
        syncBodyFields(state)
        // Unrounded, so an untouched slider gives back the stage's phase
        const { position } = stillTurn(state.body.phase, stillSpan(state.celestialType))
        $<HTMLInputElement>('export-phase').value = String(position)
        $<HTMLInputElement>('export-preview-phase').value = trimmed(position)
        $<HTMLInputElement>('export-start-phase').value = String(state.export.startPhase)
        $<HTMLInputElement>('export-end-phase').value = String(state.export.endPhase)
        $<HTMLSelectElement>('export-direction').value = state.export.direction
        scaleSelect.value = String(zoomOf(state))
        zoomPicked = state.export.zoomPicked === true
        $<HTMLInputElement>('export-frames').value = String(state.export.frameCount)
        $<HTMLInputElement>('export-columns').value = String(state.export.columns)
        $<HTMLInputElement>('export-margin').value = String(state.export.margin)
        const gif = gifFields(state)
        $<HTMLInputElement>('export-fps').value = gif.fps
        $<HTMLInputElement>('export-duration').value = gif.duration
        const durationKept = gif.duration === trimmed(state.export.frameCount / state.export.framesPerSecond)
        showFpsNote(state.export.framesPerSecond > GIF_MAX_FRAMES_PER_SECOND, durationKept ? '' : gif.duration)
        const { base, stars } = state.backdrop
        $<HTMLSelectElement>('export-background').value = base.kind
        // Unused fields take defaults, so no earlier planet's values return
        matteInput.value = base.kind === 'solid' ? base.color : '#000000'
        $<HTMLInputElement>('export-gradient-phase').value = String(base.kind === 'gradient' ? base.phase : 0)
        $<HTMLInputElement>('export-stars').checked = stars !== null
        $<HTMLInputElement>('export-background-seed').value = String(stars?.seed ?? state.seed)
        $<HTMLInputElement>('export-star-density').value = String(stars?.density ?? 1)
        $<HTMLInputElement>('export-star-brightness').value = String(stars?.brightness ?? 1)
        $<HTMLInputElement>('export-star-scale').value = String(stars?.starScale ?? 1)
        $<HTMLInputElement>('export-special-stars').value = String(stars?.specialStarMix ?? 0.5)
        showValues()
        updateBackdropVisibility()
        updateLoopWarning()
        syncLookControls(state)
    }

    const requestFor = (candidateFormat: ExportFormat, recipe: SceneRecipeV3, scale?: ExportScale): RenderRequest => {
        const source = exportRecipe(recipe)
        return {
            id: `${source.celestialType}-${source.seed}-${++requestCounter}`,
            recipe: { ...source, export: { ...source.export, scale: scale ?? zoomOf(source) } },
            format: candidateFormat,
            includeMetadata: candidateFormat === 'spritesheet' || candidateFormat === 'png-sequence',
            includeLayers: $<HTMLInputElement>('export-layer-passes').checked,
            includeSequence: candidateFormat === 'spritesheet' && $<HTMLSelectElement>('export-animation-output').value === 'both',
        }
    }


    const limits = (): PreflightLimits => {
        const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        return {
            maxTextureDimension2D: options.gpu.current().textureLimit,
            maxWorkingBytes: deviceMemory ? deviceMemory * 1024 ** 3 * 0.25 : 512 * 1024 ** 2,
            maxBlobBytes: 512 * 1024 ** 2,
        }
    }

    const selectedExportFormat = (): ExportFormat => {
        if (vector) return 'svg'
        if (format === 'png') return $<HTMLSelectElement>('export-png-output').value === 'scene-package' ? 'scene-package' : 'png'
        if (format === 'gif') return 'gif'
        return $<HTMLSelectElement>('export-animation-output').value === 'sequence' ? 'png-sequence' : 'spritesheet'
    }

    // A pulsar's blur follows the frame rate and phase step, so the preview matches the download
    const previewTiming = (recipe: SceneRecipeV3): FrameTiming | null => {
        const chosen = selectedExportFormat()
        return chosen === 'gif' || chosen === 'spritesheet' || chosen === 'png-sequence' ? animationTiming(recipe.export, chosen === 'gif') : null
    }

    const updateSizeReadout = (recipe: SceneRecipeV3, sheet?: { width: number, height: number }): void => {
        const frame = bodyFrameSize(recipe.celestialType, recipe.pixels, zoomOf(recipe), recipe.knobs)
        const framed = canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs) / recipe.pixels
        const label = format === 'png' ? 'Planet in file' : 'Frame in file'
        $('export-size-readout').textContent = format === 'spritesheet' && sheet && selectedExportFormat() === 'spritesheet'
            ? `${label}: ${frame}×${frame} px · sheet ${sheet.width}×${sheet.height} px`
            : `${label}: ${frame}×${frame} px`
        const output = sheet ?? previewFrame(recipe)
        for (const id of ['export-output-size', 'export-footer-size']) $(id).textContent = `${output.width} × ${output.height} px`
        const framing = framed === 1 ? '' : `, framed ${trimmed(Number(framed.toFixed(2)))}× wide for its outer layers`
        const canvasNote = format === 'png' ? ` on a ${recipe.canvas.width}×${recipe.canvas.height} canvas` : ''
        $('export-size-detail').textContent = `${recipe.pixels} px planet${framing}, zoomed ${zoomOf(recipe)}× with hard pixel edges${canvasNote}.`
        const art = fitCanvasToArt(canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs), zoomOf(recipe), artFor(recipe))
        const fits = format !== 'png' || (art.width <= recipe.canvas.width && art.height <= recipe.canvas.height)
        setHidden($('export-size-warning'), fits)
        setDescribed(pixelsInput, 'export-size-warning', !fits)
    }

    const requestKey = ({ id: _id, ...request }: RenderRequest): string => JSON.stringify(request)

    const labelDownload = (): void => {
        download.textContent = vector ? preparedSvg ? 'Save SVG' : 'Download SVG' : format === 'png' ? 'Download PNG' : format === 'gif' ? 'Download GIF' : 'Download Spritesheet'
    }

    const syncPreparedSvg = (): void => {
        if (preparedSvg) {
            let key = ''
            try {
                key = requestKey(requestFor(selectedExportFormat(), recipeFromControls()))
            } catch {
                // No match for invalid fields
            }
            if (preparedSvg.visit !== visit || preparedSvg.key !== key) {
                preparedSvg = null
                statusOutput.textContent = ''
            }
        }
        labelDownload()
    }

    const admissionMessage = (result: ReturnType<typeof preflightRenderRequest>): string =>
        result.reasons.find((reason) => reason === BROWSER_STILL_LIMIT_REASON || isRingRefusal(reason))
        ?? result.reasons.find((reason) => reason.includes('memory')) ?? result.reasons[0] ?? ''

    const updateAdmission = (candidateRecipe?: SceneRecipeV3): void => {
        let selectedReasons: readonly string[] = []
        let recipe: SceneRecipeV3
        try {
            const canvas = canvasFromControls()
            recipe = canvasFitsRecipe(canvas)
                ? candidateRecipe ?? recipeFromControls(canvas)
                : { ...(candidateRecipe ?? recipeFromControls(state.canvas)), canvas }
        } catch (error) {
            admissionOutput.textContent = visitorMessage(error, 'Those settings do not work together. Try adjusting them.')
            setHidden(admissionOutput, false)
            download.disabled = true
            syncPreparedSvg()
            return
        }
        const currentLimits = limits()
        const timingError = timingProblem(selectedExportFormat(), recipe.export)
        // Only a visible field can show the message
        $<HTMLInputElement>('export-frames').setCustomValidity(format === 'spritesheet' ? timingError : '')
        $<HTMLInputElement>('export-duration').setCustomValidity(format === 'gif' ? timingError : '')
        if (timingError) selectedReasons = [timingError]
        let sheet: { width: number, height: number } | undefined
        for (const option of Array.from(scaleSelect.options)) {
            const scale = Number(option.value) as ExportScale
            try {
                const result = preflightRenderRequest(requestFor(selectedExportFormat(), recipe, scale), currentLimits)
                option.disabled = !result.admitted
                const widthLimited = result.estimate.output.width > currentLimits.maxTextureDimension2D
                const heightLimited = result.estimate.output.height > currentLimits.maxTextureDimension2D
                const dimension = widthLimited ? result.estimate.output.width : result.estimate.output.height
                option.title = result.admitted ? '' : admissionMessage(result)
                if (option.value === scaleSelect.value) {
                    sheet = result.estimate.output
                    const selectedMessage = format !== 'png' && (widthLimited || heightLimited)
                        ? `${option.text} would be ${dimension}px ${widthLimited ? 'wide' : 'high'}: this device tops out at ${currentLimits.maxTextureDimension2D}px.`
                        : option.title
                    selectedReasons = timingError ? [timingError, selectedMessage] : selectedMessage ? [selectedMessage] : []
                }
            } catch {
                option.disabled = true
                option.title = 'This zoom is unavailable with the current settings.'
                if (option.value === scaleSelect.value) selectedReasons = timingError ? [timingError, option.title] : [option.title]
            }
        }
        updateSizeReadout(recipe, sheet)
        showRingNote(recipe)
        selectedReasons = selectedReasons.filter(Boolean)
        admissionOutput.textContent = selectedReasons[0] ?? ''
        setHidden(admissionOutput, selectedReasons.length === 0)
        download.disabled = selectedReasons.length > 0 || controller !== null || fitPending
        syncPreparedSvg()
    }

    // Silhouette inputs only; light and placement never change it
    const artKey = (recipe: SceneRecipeV3): string => JSON.stringify([
        recipe.celestialType, recipe.seed, recipe.pixels, recipe.layers, shownPhase(recipe), recipe.body.rotation, recipe.knobs,
    ])

    // A pose change keeps the old box until the next render lands.
    function artFor(recipe: SceneRecipeV3): ArtBox | null {
        return previewArt?.cells === canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs) ? previewArt.box : null
    }

    const previewArtFresh = (recipe: SceneRecipeV3): boolean => previewArt?.exact === true && previewArt.key === artKey(recipe)

    const previewFrame = (recipe: SceneRecipeV3): { width: number, height: number } => {
        if (format === 'png') return { width: recipe.canvas.width, height: recipe.canvas.height }
        const size = bodyFrameSize(recipe.celestialType, recipe.pixels, zoomOf(recipe), recipe.knobs)
        return { width: size, height: size }
    }

    // Export pixels
    const framePlacement = (recipe: SceneRecipeV3) => {
        const frame = previewFrame(recipe)
        const cells = canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs)
        const placement = format === 'png'
            ? placeBody(recipe.body.center, frame.width, frame.height, cells, zoomOf(recipe), artFor(recipe))
            : { left: 0, top: 0, size: cells * zoomOf(recipe), art: { x: 0, y: 0, width: cells, height: cells } }
        // Export px across the planet, the unit lights are measured in; a ring or an outer layer makes the frame wider.
        const planet = placement.size * recipe.pixels / cells
        return { frame, placement, planet }
    }

    type FramePlacement = ReturnType<typeof framePlacement>
    const sunToLocal = (point: Vec2, { frame, placement, planet }: FramePlacement): Vec2 => [
        (point[0] * frame.width - placement.left - placement.size / 2) / planet,
        (point[1] * frame.height - placement.top - placement.size / 2) / planet,
    ]
    const localToSun = (local: Vec2, { frame, placement, planet }: FramePlacement): Vec2 => [
        (placement.left + placement.size / 2 + planet * local[0]) / frame.width,
        (placement.top + placement.size / 2 + planet * local[1]) / frame.height,
    ]

    const sunsFromLights = (recipe: SceneRecipeV3): readonly Vec2[] | null => {
        const placed = framePlacement(recipe)
        return lightsOf(recipe)?.map(({ position }) => localToSun(position, placed)) ?? null
    }

    const facingSuns = (recipe: SceneRecipeV3): SceneRecipeV3 => {
        const lights = lightsOf(recipe)
        if (!suns || !lights) return recipe
        const placed = framePlacement(recipe)
        const faced = lights.map((light, index) => {
            const sun = suns?.[index]
            if (!sun) return light
            const local = sunToLocal(sun, placed)
            const position = snapBodyLocalLight(local)
            // Past the range links carry, the sun follows the clipped light, so its handle never draws apart from it.
            if (local.some((value) => Math.abs(value) > LIGHT_RANGE)) suns = suns!.map((each, at) => at === index ? localToSun(position, placed) : each)
            return { ...light, position }
        })
        return { ...recipe, body: withLights(recipe.body, faced) }
    }

    const settleLights = (): void => {
        const settled = facingSuns(state)
        if (sameLighting(settled, state)) return
        state = settled
        if (changedSinceOpen) options.onRecipeChange(settled, false)
    }

    /* Keeps a dragged or nudged sun on the preview stage, where its handle shows, and inside the range links carry. */
    const constrainSun = (point: Vec2, placed: FramePlacement): Vec2 => {
        const stage = canvas.parentElement!
        const shown = canvas.getBoundingClientRect()
        const along = (value: number, offset: number, size: number, room: number): number =>
            size > 0 ? Math.min((room - offset) / size, Math.max(-offset / size, value)) : value
        const onStage: Vec2 = [
            along(point[0], canvas.offsetLeft, shown.width, stage.clientWidth),
            along(point[1], canvas.offsetTop, shown.height, stage.clientHeight),
        ]
        const local = sunToLocal(onStage, placed)
        const inRange = local.map((value) => Math.min(LIGHT_RANGE, Math.max(-LIGHT_RANGE, value))) as unknown as Vec2
        return local.every((value, index) => value === inRange[index]) ? onStage : localToSun(inRange, placed)
    }

    const previewGeometry = (recipe: SceneRecipeV3): PreviewGeometry => {
        const { frame, placement, planet } = framePlacement(recipe)
        const scale = zoomOf(recipe)
        const scaleX = canvas.width / frame.width
        const scaleY = canvas.height / frame.height
        const sizeX = placement.size * scaleX
        const sizeY = placement.size * scaleY
        const frameCenter: Vec2 = [placement.left * scaleX + sizeX / 2, placement.top * scaleY + sizeY / 2]
        return {
            left: placement.left * scaleX, top: placement.top * scaleY, sizeX, sizeY, scaleX,
            artCenter: [
                (placement.left + (placement.art.x + placement.art.width / 2) * scale) * scaleX,
                (placement.top + (placement.art.y + placement.art.height / 2) * scale) * scaleY,
            ],
            artSize: [placement.art.width * scale * scaleX, placement.art.height * scale * scaleY],
            lights: (lightsOf(recipe) ?? []).map(({ position }, index): Vec2 => {
                const sun = suns?.[index]
                return sun
                    ? [sun[0] * canvas.width, sun[1] * canvas.height]
                    : [frameCenter[0] + position[0] * planet * scaleX, frameCenter[1] + position[1] * planet * scaleY]
            }),
        }
    }

    const drawGuides = (context: CanvasRenderingContext2D, recipe: SceneRecipeV3): void => {
        context.save()
        context.strokeStyle = 'rgba(129,140,248,.85)'
        context.lineWidth = 1
        context.setLineDash([5, 4])
        const { width, height } = context.canvas
        if (isCentered(recipe.body.center[0])) {
            context.beginPath(); context.moveTo(width / 2, 0); context.lineTo(width / 2, height); context.stroke()
        }
        if (isCentered(recipe.body.center[1])) {
            context.beginPath(); context.moveTo(0, height / 2); context.lineTo(width, height / 2); context.stroke()
        }
        context.restore()
    }

    // Fit the export frame inside the stage in JS: sizing the canvas from its box would feed back.
    const sizePreviewCanvas = (): void => {
        const stage = $('export-preview-stage')
        const padding = getComputedStyle(stage)
        const room = {
            width: stage.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight),
            height: stage.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom),
        }
        const frame = previewFrame(state)
        // Margin for a centered planet's full light reach, so a tight frame keeps light handles on the stage
        const reach = lightsOf(state)?.length ? LIGHT_REACH * state.pixels * zoomOf(state) : 0
        const outerWidth = frame.width + 2 * Math.max(0, reach - frame.width / 2)
        const outerHeight = frame.height + 2 * Math.max(0, reach - frame.height / 2)
        // An overflowing axis also spares the handle's width, so its center can reach the light's edge unpinned.
        const spareX = outerWidth > frame.width ? lightHandleSize : 0
        const spareY = outerHeight > frame.height ? lightHandleSize : 0
        const fit = Math.max(0, Math.min((room.width - spareX) / outerWidth, (room.height - spareY) / outerHeight))
        const width = frame.width * fit
        const height = frame.height * fit
        canvas.style.inlineSize = `${width}px`
        canvas.style.blockSize = `${height}px`
        canvas.width = Math.max(1, Math.round(width))
        canvas.height = Math.max(1, Math.round(height))
    }

    const positionHandles = (recipe: SceneRecipeV3, geometry: PreviewGeometry): void => {
        const bounds = canvas.getBoundingClientRect()
        const scaleX = bounds.width / canvas.width
        const scaleY = bounds.height / canvas.height
        const left = canvas.offsetLeft
        const top = canvas.offsetTop
        const bodyX = left + geometry.artCenter[0] * scaleX
        const bodyY = top + geometry.artCenter[1] * scaleY
        bodyHandle.style.left = `${bodyX}px`
        bodyHandle.style.top = `${bodyY}px`
        bodyHandle.style.setProperty('--export-body-handle-size', `${Math.max(16, Math.min(36, geometry.sizeX * scaleX * 0.5))}px`)
        const artWidth = geometry.artSize[0] * scaleX
        bodyHandle.style.setProperty('--export-art-inline', `${artWidth}px`)
        bodyHandle.style.setProperty('--export-art-block', `${geometry.artSize[1] * scaleY}px`)
        bodyHandle.hidden = format !== 'png'
        const lights = lightsOf(recipe)
        lightHandles.forEach((handle, index) => {
            const point = geometry.lights[index]
            const light = lights?.[index]
            handle.hidden = !point || !light?.on
            if (handle.hidden || !point || !light) return
            const locked = options.isLightLocked(index)
            handle.toggleAttribute('data-locked', locked)
            handle.setAttribute('aria-disabled', String(locked))
            handle.title = locked ? 'This light is locked in the editor' : ''
            handle.style.setProperty('--light-color', light.color)
            handle.style.setProperty('--light-ink', inkOn(parseHex(light.color) ?? 0xffffff))
            // Reset to measure the natural size, not the last ring
            handle.style.removeProperty('--export-light-handle-size')
            // The stage clips overflow, so a light beyond it pins to the edge; drags still move it from the true spot.
            const half = handle.offsetWidth / 2
            const stage = canvas.parentElement!
            const lightX = Math.min(Math.max(left + point[0] * scaleX, half), stage.clientWidth - half)
            const lightY = Math.min(Math.max(top + point[1] * scaleY, half), stage.clientHeight - half)
            handle.style.left = `${lightX}px`
            handle.style.top = `${lightY}px`
            // A small planet would vanish under an overlapping badge, so the handle widens into a ring
            const gap = Math.hypot(lightX - bodyX, lightY - bodyY)
            const [bodySize, lightSize] = [bodyHandle.offsetWidth, handle.offsetWidth]
            lightHandleSize = lightSize
            const ring = !bodyHandle.hidden && artWidth < SMALL_PLANET && gap < (bodySize + lightSize) / 2
            handle.toggleAttribute('data-ring', ring)
            if (ring) handle.style.setProperty('--export-light-handle-size', `${2 * gap + bodySize + 12}px`)
        })
    }

    const drawPreview = (recipe: SceneRecipeV3): void => {
        const context = canvas.getContext('2d')
        if (!context) return
        context.imageSmoothingEnabled = false
        const shown = exportRecipe(recipe)
        const frame = previewFrame(recipe)
        const raster = format !== 'png' && frame.width <= FROZEN_BACKDROP_PREVIEW_LIMIT
            ? { width: frame.width, height: frame.height }
            : { width: canvas.width, height: canvas.height }
        const backdropKey = JSON.stringify([raster.width, raster.height, shown.backdrop])
        const opened = visit
        if (backdropKey !== previewBackdropKey) {
            const backdropCanvas = document.createElement('canvas')
            backdropCanvas.width = raster.width
            backdropCanvas.height = raster.height
            previewBackdropCanvas = null
            previewBackdropKey = backdropKey
            const backdropContext = backdropCanvas.getContext('2d')
            if (backdropContext) {
                void previewBackdrop(backdropContext, shown).then(() => {
                    if (previewBackdropKey !== backdropKey || opened !== visit) return
                    previewBackdropCanvas = backdropCanvas
                    drawPreview(state)
                }).catch(() => {
                    if (previewBackdropKey !== backdropKey || opened !== visit) return
                    showError('The preview background could not load. Check your connection, then try again.', 'preview')
                })
            }
        }
        context.clearRect(0, 0, canvas.width, canvas.height)
        if (previewBackdropCanvas) context.drawImage(previewBackdropCanvas, 0, 0, canvas.width, canvas.height)
        const geometry = previewGeometry(recipe)
        if (previewBody) context.drawImage(previewBody, geometry.left, geometry.top, geometry.sizeX, geometry.sizeY)
        // The exporter's whole-pixel shift, scaled to the preview and never below one preview pixel.
        const aberration = effectiveChromaticAberration(shown, frame.width)
        if (aberration > 0) {
            const image = context.getImageData(0, 0, canvas.width, canvas.height)
            applyChromaticAberration(image.data, canvas.width, canvas.height, Math.max(1, Math.round(aberration * geometry.scaleX)))
            context.putImageData(image, 0, 0)
        }
        if (format === 'png') drawGuides(context, recipe)
        positionHandles(recipe, geometry)
    }

    const renderPreview = async (): Promise<void> => {
        if (workspace.hidden || previewHeld) return
        const generation = ++previewGeneration
        previewController?.abort(new DOMException('The preview was superseded.', 'AbortError'))
        const previewAbort = new AbortController()
        previewController = previewAbort
        let recipe: SceneRecipeV3
        try {
            const validCanvas = canvasFitsRecipe(canvasFromControls())
            recipe = fitPending ? recipeForFit() : recipeFromControls()
            if (validCanvas) state = recipe
            // The first preview after opening is no edit, so it must not rewrite the link.
            if (changedSinceOpen && validCanvas) options.onRecipeChange(recipe, false)
            updateAdmission(recipe)
            syncLookControls(recipe)
        } catch (error) {
            fitPending = false
            const message = visitorMessage(error, 'Those settings do not work together. Try adjusting them.')
            if (message === BROWSER_STILL_LIMIT_REASON || message === canvasDeviceRefusal) clearError('preview')
            else showError(message, 'preview')
            updateAdmission()
            download.disabled = true
            return
        }
        clearError('preview')
        sizePreviewCanvas()
        const giveUpFit = (): void => {
            if (!fitPending) return
            fitPending = false
            updateAdmission()
        }
        try {
            const currentLimits = limits()
            const cells = canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs)
            const still = isCompositeStill(selectedExportFormat())
            const side = still ? compositePreviewSide(recipe.celestialType, recipe.pixels, currentLimits, recipe.knobs) : cells
            const structure = JSON.stringify({
                generation: options.gpu.current().generation,
                side,
                celestialType: recipe.celestialType, seed: recipe.seed, pixels: recipe.pixels,
                palette: recipe.palette, layers: recipe.layers, dither: ditherModeOf(recipe), look: recipe.look, knobs: recipe.knobs,
            })
            if (structure !== previewStructure) {
                previewSession?.dispose()
                previewSession = null
                previewBody = null
                previewStructure = structure
            }
            const refusal = still
                ? cells > BROWSER_STILL_LIMIT ? BROWSER_STILL_LIMIT_REASON
                    : side === 0 ? 'This preview needs more memory. Try fewer pixels.' : ''
                : previewRefusal(recipe.celestialType, recipe.pixels, currentLimits, recipe.knobs)
            if (refusal) {
                previewArt = null
                if (!still || cells <= BROWSER_STILL_LIMIT) showError(refusal, 'preview')
                giveUpFit()
                drawPreview(state)
                return
            }
            if (!previewSession) {
                if (previewAbort.signal.aborted || generation !== previewGeneration) return
                const session = await createExportSession(recipe, options.gpu, { signal: previewAbort.signal, previewSide: side })
                if (previewAbort.signal.aborted || generation !== previewGeneration) {
                    session.dispose()
                    return
                }
                previewSession = session
            }
            // The export settings decide how far a slow ring has turned.
            Object.assign(previewSession.recipe, { body: recipe.body, export: recipe.export })
            const frame = await previewSession.renderFrame(shownPhase(recipe), {
                requestId: 'preview', signal: previewAbort.signal, timing: previewTiming(recipe),
            })
            if (previewAbort.signal.aborted || generation !== previewGeneration) return
            acceptFrame(frame, recipe)
            if (fitPending) {
                if (side < cells && !previewArtFresh(recipe)) {
                    drawPreview(state)
                    const tileSide = exportTileSide(currentLimits.maxTextureDimension2D)
                    if (!tileSide) throw new Error('This device cannot render the tiles needed to fit the canvas.')
                    previewSession.dispose()
                    previewSession = null
                    let box: ArtBox | null
                    try {
                        await options.gpu.current().queue.idle()
                        if (previewAbort.signal.aborted || generation !== previewGeneration) return
                        box = await scanStillArt(recipe, { gpu: options.gpu, signal: previewAbort.signal }, tileSide)
                    } finally {
                        if (!previewAbort.signal.aborted && generation === previewGeneration) {
                            const restored = await createExportSession(recipe, options.gpu, { signal: previewAbort.signal, previewSide: side })
                            if (previewAbort.signal.aborted || generation !== previewGeneration) restored.dispose()
                            else previewSession = restored
                        }
                    }
                    if (previewAbort.signal.aborted || generation !== previewGeneration) return
                    previewArt = { key: artKey(recipe), cells, box, exact: true }
                }
                fitPending = false
                applyFit()
                return
            }
            // Edits can land while this render awaits, so the current state settles, not this render's recipe.
            if (!drag) settleLights()
            if (!sameLighting(state, recipe)) requestRelight()
            drawPreview(state)
        } catch (error) {
            if (!previewAbort.signal.aborted && generation === previewGeneration) {
                console.error('Export preview failed.', error)
                showError(visitorMessage(error, 'The preview could not be drawn. Try different settings.'), 'preview')
                giveUpFit()
            }
        }
    }

    function acceptFrame(frame: ExportFrame, recipe: SceneRecipeV3): void {
        previewBody = frameCanvas(frame)
        const previous = previewArt
        const key = artKey(recipe)
        const cells = canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs)
        const exact = frame.width === cells
        if (!exact && previous?.key === key && previous.exact) return
        let box = alphaBounds(frame.pixels, frame.width, frame.height)
        if (!exact && box) {
            const scale = cells / frame.width
            const x = Math.floor(box.x * scale)
            const y = Math.floor(box.y * scale)
            box = { x, y, width: Math.ceil((box.x + box.width) * scale) - x, height: Math.ceil((box.y + box.height) * scale) - y }
        }
        previewArt = { key, cells, box, exact }
        if (previous?.cells !== previewArt.cells || JSON.stringify(previous.box) !== JSON.stringify(previewArt.box)) updateAdmission()
    }

    /* Coalesces light moves: one render in flight, one queued, each taking the newest light. A debounce would never relight during a steady drag. */
    const runRelight = async (): Promise<void> => {
        relightQueued = false
        if (!relightWanted) return
        relightWanted = false
        const session = previewSession
        const signal = previewController?.signal
        const recipe = state
        // A session built for other settings cannot relight; the full preview path rebuilds it
        if (!session || !signal || signal.aborted || workspace.hidden
            || session.recipe.pixels !== recipe.pixels || session.recipe.celestialType !== recipe.celestialType) {
            schedulePreview()
            return
        }
        try {
            Object.assign(session.recipe, { body: recipe.body, export: recipe.export })
            const frame = await session.renderFrame(shownPhase(recipe), { requestId: 'preview-light', signal, timing: previewTiming(recipe) })
            if (signal.aborted || session !== previewSession || workspace.hidden) return
            acceptFrame(frame, recipe)
            drawPreview(state)
        } catch (error) {
            if (!signal.aborted) {
                console.error('Export preview failed.', error)
                showError(visitorMessage(error, 'The preview could not be drawn. Try different settings.'), 'preview')
            }
        }
    }

    const requestRelight = (): void => {
        relightWanted = true
        if (relightQueued) return
        relightQueued = true
        previewWork = previewWork.then(runRelight, runRelight)
    }

    const schedulePreview = (): void => {
        previewController?.abort(new DOMException('The preview was superseded.', 'AbortError'))
        window.clearTimeout(previewTimer)
        previewTimer = window.setTimeout(() => {
            if (workspace.hidden) return
            previewWork = previewWork.then(renderPreview, renderPreview)
        }, 80)
    }

    // Runs on the preview chain, so no preview render is mid-flight when the session goes.
    const releasePreview = (): Promise<void> => {
        previewHeld = true
        previewController?.abort(new DOMException('The preview was superseded.', 'AbortError'))
        window.clearTimeout(previewTimer)
        const release = (): void => {
            previewSession?.dispose()
            previewSession = null
            previewStructure = ''
            previewBody = null
        }
        previewWork = previewWork.then(release, release)
        return previewWork
    }

    const setProgress = (event: RenderProgress): void => {
        const ratio = event.total === 0 ? 0 : event.completed / event.total
        progress.value = ratio * 100
        progressValue.textContent = `${Math.round(ratio * 100)}%`
        progressLabel.textContent = `${event.stage[0]!.toUpperCase()}${event.stage.slice(1)}…`
    }

    const showHelp = (): void => {
        const lit = lightsOf(state) !== null
        const help = format === 'png' ? lit ? 'Drag the planet or its lights' : 'Drag the planet' : 'Drag a light'
        $('export-help-drag').textContent = help
        setHidden($('export-help-snap'), format !== 'png')
        setHidden($('export-preview-help'), format !== 'png' && !lit)
    }

    const open = (nextFormat: ComposerFormat): void => {
        visit += 1
        vector = nextFormat === 'svg'
        format = nextFormat === 'svg' ? 'png' : nextFormat
        state = seedLook(validateSceneRecipe(options.currentRecipe()))
        // A waiting Fit must not resize this session's canvas
        fitPending = false
        changedSinceOpen = false
        suns = null
        // Art boxes match by frame size alone, so another planet's would be reused
        previewArt = null
        preparedSvg = null
        statusOutput.textContent = ''
        errorSource = null
        setHidden(errorOutput, true)
        syncControls()
        setHidden(workspace, false)
        setHidden(form, false)
        setHidden(footer, false)
        setHidden($('export-static-controls'), format !== 'png')
        setHidden($('export-animated-controls'), format === 'png')
        setHidden($('export-png-controls'), format !== 'png' || vector)
        setHidden($('export-gif-controls'), format !== 'gif')
        setHidden($('export-spritesheet-controls'), format !== 'spritesheet')
        // Animated frames are always centered, so only PNG offers a planet handle
        setHidden(bodyHandle, format !== 'png')
        updateBackdropVisibility()
        showHelp()
        $('export-title').textContent = vector ? 'SVG Export' : format === 'png' ? 'PNG Export' : format === 'gif' ? 'Animated GIF' : 'Spritesheet'
        updateAdmission()
        schedulePreview()
    }

    const commitBody = (recipe: SceneRecipeV3, relight: boolean): void => {
        changedSinceOpen = true
        state = recipe
        syncBodyFields(recipe)
        syncPreparedSvg()
        options.onRecipeChange(recipe, true)
        drawPreview(recipe)
        if (relight) requestRelight()
    }

    // Edits that wait for the next preview to land still reach the link at once.
    const finishEdit = (): void => {
        if (!changedSinceOpen) return
        let recipe: SceneRecipeV3
        try {
            recipe = recipeFromControls()
        } catch {
            return
        }
        options.onRecipeChange(recipe, true)
    }

    const TIMING_FIELDS = ['export-fps', 'export-duration', 'export-frames', 'export-start-phase', 'export-end-phase', 'export-direction']
    form.addEventListener('input', (event) => {
        // A cleared field is the first step of typing a new number, so the recipe waits for one.
        if (isBlankField(event.target)) return
        changedSinceOpen = true
        const target = event.target as HTMLElement
        // Picking the zoom the rule would choose returns control to the rule.
        if (target === scaleSelect && format === 'png') zoomPicked = Number(scaleSelect.value) !== openingZoom(state.celestialType, pixelsFromControls(), canvasFromControls(), state.knobs)
        if (target === pixelsInput && sizePreset.value === 'viewport') setCanvasFields(presetSize('viewport'))
        if ([pixelsInput.id, 'export-width', 'export-height'].includes(target.id)) followZoom()
        if (target.id === 'export-fps') showFpsNote(false)
        showValues()
        updateLoopWarning()
        updateBackdropVisibility()
        updateAdmission()
        if (['export-width', 'export-height'].includes(target.id)) syncSizePreset()
        if (PLANET_MOVE_FIELDS.includes(target.id)) suns ??= sunsFromLights(state)
        else if (SUN_RELEASE_FIELDS.includes(target.id)) suns = null
        const timing = state.celestialType === 'pulsar' && TIMING_FIELDS.includes(target.id)
        if (['export-phase', 'export-preview-phase', 'export-pixels', 'export-dither'].includes(target.id) || timing || !previewBody) {
            schedulePreview()
            return
        }
        const previous = state
        try {
            state = recipeFromControls()
        } catch {
            return
        }
        options.onRecipeChange(state, false)
        if (['export-width', 'export-height', 'export-scale'].includes(target.id)) sizePreviewCanvas()
        syncLookControls(state)
        drawPreview(state)
        if (!sameLighting(previous, state)) requestRelight()
    })
    form.addEventListener('change', (event) => {
        const target = event.target as HTMLElement
        if (isBlankField(target)) target.value = fieldValue(target.id)!
        if (target.id === 'export-pixels') {
            pixelsInput.value = String(options.setPixels(Number(pixelsInput.value)))
            schedulePreview()
        }
        // Frame counts are whole, so the duration snaps to match
        if (format === 'gif' && (target.id === 'export-fps' || target.id === 'export-duration')) {
            try {
                const { frameCount, framesPerSecond } = recipeFromControls().export
                $<HTMLInputElement>('export-duration').value = trimmed(frameCount / framesPerSecond)
            } catch {
                // Text stays for admission
            }
        }
        updateAdmission()
        finishEdit()
    })
    // Switching formats would cancel the export. Focus moves on first, since a disabled button drops it.
    const lockForExport = (): void => {
        if (document.activeElement === download) cancel.focus()
        download.disabled = true
        for (const button of formatButtons) button.disabled = true
    }
    // The browser can't point at a wrong value inside a closed section, so the download would just not start.
    form.addEventListener('invalid', ({ target }) => {
        const section = (target as HTMLElement).closest('details')
        if (section) section.open = true
    }, true)
    // Native validation counts hidden fields too, so another format's leftover value would block Download unseen.
    form.noValidate = true
    const firstInvalidVisible = (): HTMLInputElement | HTMLSelectElement | undefined =>
        Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
            .find((control) => !control.closest('[hidden]') && !control.checkValidity())
    form.addEventListener('submit', (event) => {
        event.preventDefault()
        if (controller || fitPending) return
        const invalid = firstInvalidVisible()
        if (invalid) {
            invalid.reportValidity()
            return
        }
        syncPreparedSvg()
        // The save dialog opens before any await, while the click's user activation lasts
        if (preparedSvg) {
            savePreparedSvg(preparedSvg)
            return
        }
        void (async () => {
            const activeController = new AbortController()
            controller = activeController
            const mine = visit
            setHidden(cancel, false)
            lockForExport()
            setHidden(progressWrap, false)
            clearError('export')
            statusOutput.textContent = 'Preparing export…'
            let saveTarget: ExportSaveTarget = { handle: null }
            try {
                const exportFormat = selectedExportFormat()
                const request = requestFor(exportFormat, recipeFromControls())
                const extension = exportExtension(exportFormat, request.includeMetadata)
                // An SVG can be refused only after encoding, so no dialog until Save SVG
                const prepareOnly = exportFormat === 'svg'
                if (!prepareOnly) {
                    saveTarget = await acquireExportSaveTarget(
                        exportFilename(request.recipe, exportFormat, request.includeMetadata), exportMediaType(extension))
                }
                if (activeController.signal.aborted) throw activeController.signal.reason
                const { celestialType, pixels, knobs } = request.recipe
                // Preflight counts a live and an export beam bake, so a preview's third one must go too.
                if (holdsBeamBake(celestialType) || canonicalFrameSize(celestialType, pixels, knobs) >= PREVIEW_RELEASE_SIDE) await releasePreview()
                if (activeController.signal.aborted) throw activeController.signal.reason
                const runners: Record<ExportFormat, ExportRunner> = {
                    png: exportCompositePng,
                    svg: exportCompositeSvg,
                    'scene-package': exportScenePackage,
                    gif: exportGif,
                    spritesheet: exportSpritesheet,
                    'png-sequence': exportPngSequence,
                }
                const runOptions: AnimatedExportRunOptions = {
                    gpu: options.gpu, signal: activeController.signal, onProgress: (event) => { if (mine === visit) setProgress(event) },
                    oneBitTransparency: $<HTMLInputElement>('export-gif-transparency').checked,
                    preflightLimits: limits(),
                }
                const output = await runners[exportFormat](request, runOptions)
                if (prepareOnly) {
                    const file = output.files[0]
                    if (mine !== visit || !file) return
                    preparedSvg = { key: requestKey(request), visit: mine, file }
                    statusOutput.textContent = svgReady(file)
                    return
                }
                for (const file of output.files) await saveExportFile(file, { signal: activeController.signal }, saveTarget)
                if (mine === visit) statusOutput.textContent = output.warnings.length ? output.warnings.join(' ') : `Saved ${output.files.map((file) => file.filename).join(', ')}.`
            } catch (error) {
                await discardSaveTarget(saveTarget)
                if (mine !== visit) return
                if (error instanceof DOMException && error.name === 'AbortError') statusOutput.textContent = 'Export canceled.'
                else {
                    statusOutput.textContent = ''
                    console.error('Export failed.', error)
                    showError(visitorMessage(error, 'Something went wrong during export. Try again, or try a smaller size.'), 'export')
                }
            } finally {
                if (controller === activeController) controller = null
                if (previewHeld) {
                    previewHeld = false
                    if (!workspace.hidden) schedulePreview()
                }
                const refocus = document.activeElement === cancel
                for (const button of formatButtons) button.disabled = false
                setHidden(cancel, true)
                setHidden(progressWrap, true)
                updateAdmission()
                if (refocus && mine === visit) download.focus()
            }
        })()
    })
    const savePreparedSvg = (prepared: NonNullable<typeof preparedSvg>): void => {
        void (async () => {
            const activeController = new AbortController()
            controller = activeController
            clearError('export')
            const { file } = prepared
            let target: ExportSaveTarget = { handle: null }
            try {
                target = await acquireExportSaveTarget(file.filename, file.mediaType)
                // The button stays enabled to keep focus, so the status says why a click does nothing
                if (prepared.visit === visit) statusOutput.textContent = 'Saving SVG…'
                await saveExportFile(file, { signal: activeController.signal }, target)
                if (prepared.visit !== visit) return
                if (preparedSvg === prepared) preparedSvg = null
                statusOutput.textContent = `Saved ${file.filename}.`
            } catch (error) {
                await discardSaveTarget(target)
                if (prepared.visit !== visit) return
                if (error instanceof DOMException && error.name === 'AbortError') {
                    if (preparedSvg === prepared) statusOutput.textContent = 'Save canceled. The SVG is still ready.'
                } else {
                    console.error('Export failed.', error)
                    if (preparedSvg === prepared) statusOutput.textContent = svgReady(file)
                    showError(visitorMessage(error, 'Something went wrong while saving the export. Try again.'), 'export')
                }
            } finally {
                if (controller === activeController) controller = null
                updateAdmission()
            }
        })()
    }
    cancel.addEventListener('click', () => { controller?.abort(new DOMException('The export was canceled.', 'AbortError')) })
    matteSwatch.addEventListener('click', () => {
        const tell = (type: string): void => { matteInput.dispatchEvent(new Event(type, { bubbles: true })) }
        options.pickColor(matteSwatch, {
            title: 'Backdrop color', color: matteInput.value, reset: '#000000', quickPicks: state.palette.flat(),
            onChange: (hex) => {
                matteInput.value = hex
                tell('input')
            },
            onCommit: () => { tell('change') },
        })
    })
    const close = (): void => {
        settleDrag()
        let closingRecipe = state
        try {
            closingRecipe = recipeFromControls()
        } catch {
            // Last valid recipe stands
        }
        visit += 1
        preparedSvg = null
        fitPending = false
        controller?.abort(new DOMException('The export was canceled.', 'AbortError'))
        previewController?.abort(new DOMException('The preview was closed.', 'AbortError'))
        previewController = null
        window.clearTimeout(previewTimer)
        previewTimer = 0
        previewSession?.dispose()
        previewSession = null
        previewStructure = ''
        previewBody = null
        previewBackdropCanvas = null
        previewBackdropKey = ''
        setHidden(workspace, true)
        setHidden(form, true)
        setHidden(footer, true)
        setHidden(cancel, true)
        setHidden(progressWrap, true)
        state = closingRecipe
        options.onClose(closingRecipe, changedSinceOpen)
    }
    $('export-background-reroll').addEventListener('click', () => {
        changedSinceOpen = true
        $<HTMLInputElement>('export-background-seed').value = String(Math.floor(Math.random() * 1_000_000))
        syncPreparedSvg()
        schedulePreview()
        finishEdit()
    })
    sizePreset.addEventListener('change', () => {
        changedSinceOpen = true
        suns = null
        if (sizePreset.value !== 'custom') setCanvasFields(presetSize(sizePreset.value))
        followZoom()
        schedulePreview()
    })
    function applyFit(): void {
        let recipe: SceneRecipeV3
        try {
            recipe = recipeForFit()
        } catch {
            updateAdmission()
            return
        }
        const fit = proposeFit(requestFor(selectedExportFormat(), recipe), artFor(recipe), limits())
        if ('refusal' in fit) {
            showError(fit.refusal, 'preview')
            updateAdmission()
            return
        }
        // The crop leaves the recipe's lights as they are, so the suns reset and re-anchor on the next move.
        suns = null
        // The fit assumes this zoom, so it stays
        if (format === 'png') zoomPicked = true
        $<HTMLInputElement>('export-width').value = String(fit.canvas.width)
        $<HTMLInputElement>('export-height').value = String(fit.canvas.height)
        $<HTMLInputElement>('export-body-x').value = '0.5'
        $<HTMLInputElement>('export-body-y').value = '0.5'
        syncSizePreset()
        updateAdmission()
        schedulePreview()
        finishEdit()
    }
    $('export-fit-canvas').addEventListener('click', () => {
        changedSinceOpen = true
        let recipe: SceneRecipeV3
        try {
            recipe = recipeForFit()
        } catch {
            return
        }
        if (previewArtFresh(recipe)) applyFit()
        else {
            fitPending = true
            updateAdmission()
            schedulePreview()
        }
    })

    const moveSun = (index: number, point: Vec2, placed: FramePlacement): void => {
        suns = suns?.map((sun, each) => each === index ? constrainSun(point, placed) : sun) ?? null
    }

    // Plain Pointer Events with capture: handles live in canvas space, so no drag-and-drop layer is needed.
    const recipeAt = (event: PointerEvent): SceneRecipeV3 | null => {
        if (!drag) return null
        const bounds = canvas.getBoundingClientRect()
        const delta: Vec2 = [
            (event.clientX - drag.startClient[0]) * canvas.width / bounds.width,
            (event.clientY - drag.startClient[1]) * canvas.height / bounds.height,
        ]
        const start = drag.startRecipe.body
        if (drag.kind === 'body') {
            const center: [number, number] = [start.center[0] + delta[0] / canvas.width, start.center[1] + delta[1] / canvas.height]
            if (!event.altKey) {
                if (Math.abs(center[0] - 0.5) * canvas.width < SNAP_DISTANCE) center[0] = 0.5
                if (Math.abs(center[1] - 0.5) * canvas.height < SNAP_DISTANCE) center[1] = 0.5
            }
            // Download rereads the 4-decimal Planet X/Y fields, so lights face from that center
            const rounded: Vec2 = [Number(trimmed(center[0])), Number(trimmed(center[1]))]
            return facingSuns({ ...drag.startRecipe, body: { ...start, center: rounded } })
        }
        const from = drag.startSuns?.[drag.lightIndex]
        if (!from) return null
        moveSun(drag.lightIndex, [from[0] + delta[0] / canvas.width, from[1] + delta[1] / canvas.height], framePlacement(drag.startRecipe))
        return facingSuns(drag.startRecipe)
    }

    const startDrag = (kind: DragKind, event: PointerEvent, target: HTMLElement, lightIndex = 0): void => {
        if (event.button !== 0 || drag || workspace.hidden || (kind === 'body' && format !== 'png')) return
        let recipe: SceneRecipeV3
        try {
            recipe = recipeFromControls()
        } catch {
            return
        }
        if (kind === 'light' && !lightsOf(recipe)?.[lightIndex]) return
        const priorSuns = suns
        suns ??= sunsFromLights(recipe)
        event.preventDefault()
        // preventDefault cancels the click's focus, and arrow-key nudges listen on the handles
        const handle = kind === 'body' ? bodyHandle : target
        handle.focus({ preventScroll: true })
        if (kind === 'body') bodyHandle.toggleAttribute('data-dragging', true)
        target.setPointerCapture(event.pointerId)
        drag = {
            kind, lightIndex, pointerId: event.pointerId, target, startClient: [event.clientX, event.clientY],
            startRecipe: recipe, priorSuns, startSuns: suns, moved: false,
        }
    }

    const moveDrag = (event: PointerEvent): void => {
        if (!drag || event.pointerId !== drag.pointerId) return
        const recipe = recipeAt(event)
        if (!recipe) return
        drag.moved = true
        const previous = state
        state = recipe
        syncBodyFields(recipe)
        syncPreparedSvg()
        drawPreview(recipe)
        if (!sameLighting(previous, recipe)) requestRelight()
    }

    const endDrag = (event: PointerEvent): void => {
        if (!drag || event.pointerId !== drag.pointerId) return
        const finished = drag
        bodyHandle.removeAttribute('data-dragging')
        // Lost capture carries no trustworthy position
        const recipe = !finished.moved ? null : event.type === 'lostpointercapture' ? state : recipeAt(event) ?? state
        drag = null
        if (finished.target.hasPointerCapture(event.pointerId)) finished.target.releasePointerCapture(event.pointerId)
        if (recipe) {
            commitBody(facingSuns(recipe), lightsOf(recipe) !== null)
            return
        }
        suns = finished.priorSuns
        const shown = state
        settleLights()
        if (sameLighting(shown, state) || workspace.hidden) return
        drawPreview(state)
        requestRelight()
    }

    function settleDrag(): void {
        if (!drag) return
        const finished = drag
        drag = null
        bodyHandle.removeAttribute('data-dragging')
        if (finished.target.hasPointerCapture(finished.pointerId)) finished.target.releasePointerCapture(finished.pointerId)
        if (finished.moved) {
            changedSinceOpen = true
            state = facingSuns(state)
        } else {
            suns = finished.priorSuns
        }
        syncBodyFields(state)
    }

    function cancelDrag(): void {
        if (!drag) return
        const finished = drag
        drag = null
        bodyHandle.removeAttribute('data-dragging')
        if (finished.target.hasPointerCapture(finished.pointerId)) finished.target.releasePointerCapture(finished.pointerId)
        state = finished.startRecipe
        suns = finished.priorSuns
        settleLights()
        syncBodyFields(state)
        if (workspace.hidden) return
        drawPreview(state)
        if (lightsOf(state)) requestRelight()
    }

    bodyHandle.addEventListener('pointerdown', (event) => { startDrag('body', event, bodyHandle) })
    const pressCanvas = (event: PointerEvent): void => {
        let recipe: SceneRecipeV3
        try {
            recipe = recipeFromControls()
        } catch {
            return
        }
        const body = previewGeometry(recipe)
        const bounds = canvas.getBoundingClientRect()
        const point: Vec2 = [(event.clientX - bounds.left) * canvas.width / bounds.width, (event.clientY - bounds.top) * canvas.height / bounds.height]
        if (point[0] >= body.left && point[0] <= body.left + body.sizeX && point[1] >= body.top && point[1] <= body.top + body.sizeY) {
            startDrag('body', event, canvas)
        }
    }
    canvas.addEventListener('pointerdown', pressCanvas)
    // A widened ring grabs only near its edge, and stacked handles overlap, so the press goes to the nearest one it is on.
    const lightUnder = (event: PointerEvent): number => {
        let nearest = -1
        let shortest = Infinity
        lightHandles.forEach((handle, index) => {
            if (handle.hidden || options.isLightLocked(index)) return
            const box = handle.getBoundingClientRect()
            const fromCenter = Math.max(Math.abs(event.clientX - (box.left + box.width / 2)), Math.abs(event.clientY - (box.top + box.height / 2)))
            const radius = box.width / 2
            const ring = handle.hasAttribute('data-ring')
            const onBadge = ring && Math.max(Math.abs(event.clientX - box.left), Math.abs(event.clientY - box.top)) <= BADGE_SIZE / 2
            if (onBadge) {
                [nearest, shortest] = [index, 0]
                return
            }
            if (fromCenter > radius || (ring && fromCenter < radius - RING_GRAB_BAND)) return
            const miss = ring ? radius - fromCenter : fromCenter
            // A tie goes to the later handle, drawn on top
            if (miss <= shortest) [nearest, shortest] = [index, miss]
        })
        return nearest
    }
    for (const handle of lightHandles) {
        handle.addEventListener('pointerdown', (event) => {
            const index = lightUnder(event)
            if (index < 0) pressCanvas(event)
            else startDrag('light', event, lightHandles[index]!, index)
        })
    }
    for (const target of [bodyHandle, ...lightHandles, canvas] as HTMLElement[]) {
        target.addEventListener('pointermove', moveDrag)
        target.addEventListener('pointerup', endDrag)
        target.addEventListener('pointercancel', (event) => { if (event.pointerId === drag?.pointerId) cancelDrag() })
        target.addEventListener('lostpointercapture', endDrag)
    }

    const nudge = (event: KeyboardEvent, kind: DragKind, lightIndex = 0): void => {
        const deltas: Partial<Record<string, Vec2>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
        const delta = deltas[event.key]
        if (!delta || drag || (kind === 'body' && format !== 'png') || (kind === 'light' && options.isLightLocked(lightIndex))) return
        event.preventDefault()
        let recipe: SceneRecipeV3
        try {
            recipe = recipeFromControls()
        } catch {
            return
        }
        const step = event.shiftKey ? 10 : 1
        suns ??= sunsFromLights(recipe)
        if (kind === 'body') {
            const cells = canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs)
            const art = artFor(recipe) ?? { width: cells, height: cells }
            const span: Vec2 = [art.width * zoomOf(recipe), art.height * zoomOf(recipe)]
            const nudged = nudgeNormalizedCenter(recipe.body.center, recipe.canvas.width, recipe.canvas.height, delta[0] * step, delta[1] * step, span)
            const center: Vec2 = [Number(trimmed(nudged[0])), Number(trimmed(nudged[1]))]
            const moved = facingSuns({ ...recipe, body: { ...recipe.body, center } })
            commitBody(moved, !sameLighting(recipe, moved))
            return
        }
        const sun = suns?.[lightIndex]
        if (!sun) return
        const placed = framePlacement(recipe)
        // One output pixel per press, never less than one 4-decimal link step of a planet width
        const pixels = step * Math.max(1, placed.planet * 1e-4)
        moveSun(lightIndex, [sun[0] + delta[0] * pixels / placed.frame.width, sun[1] + delta[1] * pixels / placed.frame.height], placed)
        commitBody(facingSuns(recipe), true)
    }
    bodyHandle.addEventListener('keydown', (event) => { nudge(event, 'body') })
    lightHandles.forEach((handle, index) => { handle.addEventListener('keydown', (event) => { nudge(event, 'light', index) }) })

    const resetPreview = (): void => {
        previewSession?.dispose()
        previewSession = null
        previewStructure = ''
        if (!workspace.hidden) schedulePreview()
    }

    new ResizeObserver(() => {
        if (workspace.hidden) return
        syncSizePreset()
        sizePreviewCanvas()
        drawPreview(state)
    }).observe(workspace)

    return {
        open,
        close,
        recipe: () => {
            if (workspace.hidden) return state
            try {
                return recipeFromControls()
            } catch {
                return state
            }
        },
        resetPreview,
    }
}
