import { LinearSRGBColorSpace, Mesh, PerspectiveCamera, type Material, type WebGPURenderer } from 'three/webgpu'
import WebGL from 'three/addons/capabilities/WebGL.js'
import { createBackground, type BackgroundMode } from './background'
import { completePipelines, createGpuContext, deviceLoss, onDeviceLoss, type GpuHost } from './gpu'
import { createLiveView, type LiveView } from './liveView'
import { createPlanetCache } from './planetCache'
import { offEdge } from './tsl/disk/spec'
import { createLoading, type LoadingKey } from './ui/loading'
import { Color } from './palette'
import type { PaletteController } from './paletteSystem'
import { createThrottle } from './throttle'
import { $, amount, moveSlider, showReadout, signed, type OnEdit } from './editor/controls'
import { createLayerList } from './editor/layerList'
import { createLightCards, type EditorLight } from './editor/lightCards'
import { createRingCards } from './editor/ringCard'
import { createSectionLock } from './editor/sectionLock'
import { setupPulsarControls } from './editor/pulsarControls'
import { setupGasControls } from './editor/gasControls'
import type { Companions, Staged } from './editor/companions'
import { setupStarShell, type Repaint, type StarCards, type StarCardsOptions } from './editor/starCards'
import { createBuddyLabel, isCropped } from './editor/buddyLabel'
import { COAST } from './editor/flick'
import { setupStageGestures } from './editor/stageGestures'
import {
    DEFAULT_ZOOM,
    clampBodyLocalToStage,
    createStageZoom,
    formatZoom,
    isDuplicateGestureWheel,
    planetScaleOnStage,
    pointerToBodyUv,
    visibleSceneHalfExtents,
    type StageScale,
} from './editor/stageZoom'
import { setupPaletteDialog } from './editor/paletteDialog'
import { backendOf, initializeForcedWebGL, initializeRenderer } from './editor/renderer'
import type { ComposerFormat, SceneComposer } from './export/composer'
import { bodyFrameCells, hostBody, lightUvToBodyLocal, liveFramingScale, overhangOf, snapLight, starSpan, tiltRadians } from './export/layout'
import { ditherModeOf, lightsOf, sameLights, withDither, withLights } from './export/sceneLook'
import { openingCanvas, openingFrames, openingZoom } from './export/openingZoom'
import type { BackdropV2, ExportScale, SceneRecipeV3 } from './export/types'
import { chromaticAberrationSetting, withChromaticAberration } from './export/effects'
import { ShareLinkError, decodeShare, defaultWorld, encodeShare, sharedNeeds, type SharedWorld } from './share/codec'
import { createLinkActions, lookupCode, openingMessage, shortCodesOn } from './share/linkActions'
import { readShareLink, withPayload } from './share/links'
import { isPayload } from './share/stream'
import { PLANET_FACTORIES, createPlanet, loadGroups, loadPlanet, type PlanetRuntime, type QuadPoint } from './tsl/registry'
import { atmosphereActive, atmosphereColorsFor, canHaveAtmosphere, defaultAtmosphere } from './tsl/atmosphereSpec'
import { ASH_SLIDERS, ashName, ashOverrides, canPuff, seededAsh, type AshSettings } from './tsl/ashSpec'
import { BUILD_ERROR } from './tsl/rock/body'
import { effectiveLights } from './tsl/lightRig'
import {
    DEFAULT_KNOBS, DEFAULT_LOOK, KNOB_LIMITS, MAX_LIGHTS, MAX_RINGS, defaultLight, hundredths, isDefaultLook, isStarType, tipLimits, wholeDegrees, type StarTypeId,
    type DitherMode, type LightSource, type PlanetKnobs,
} from './tsl/settings'
import { floraKnob, floraOf, type CapKind, type Flora, type GroundLook, type Growth } from './tsl/planets/fungalSpec'
import type { Opening } from './tsl/group/stories'
import type { Body, RealId, System } from './tsl/group/system'
import { groupRings, openingFor, rollsGroup, systemCode } from './tsl/group/systems'
import { holeCode } from './tsl/blackHole/code'
import type { HoleCard } from './tsl/blackHole/choice'
import { DEFAULT_PULSAR, seededPulsar } from './tsl/pulsar/spec'
import {
    GAS_PALETTES, keepLocked, presetLights, seededGiant, type GasPreset,
} from './tsl/planets/gasGiantSpec'
import { STANDING_SPEED, seededBody } from './tsl/seededBody'
import { NO_BUDDY, sameBuddy } from './tsl/star/buddy'
import { wrapDegrees, type StarChoice } from './tsl/star/choice'
import type { RingedChoice } from './tsl/deadStar/choice'
import { CHOICE_KEYS, choiceKnob, keptChoice, modelOf, restingColors, standingOf, type AnyChoice } from './tsl/star/family'
import { STAR_CARDS, followStar, type StarCard, type StarLocks } from './tsl/star/follow'
import { followStarRings, isSeedsRing, ridesEquator, seededRing, seededRings, seedsRingSets, standingDisk } from './tsl/ring/seeded'
import { EVERYONE, isDisk, isRocky, sameRing, seededRingColors, type RingSpec, type SheetStyle, type StyleId } from './tsl/ring/spec'
import { defaultColors } from './share/planets'
import { PLANETS, type PlanetTypeId, type PlanetValues } from './tsl/values'
import { setupColorPicker } from './ui/colorPicker'
import { setupCopyLink } from './ui/copyLink'
import { announce, part, setDescribed } from './ui/dom'
import { setAvailable } from './ui/hint'
import { setupNumberField } from './ui/numberField'
import { setupSections } from './ui/sections'
import { pressSegment, segmentField, setupSegments } from './ui/segments'
import { setupSelects } from './ui/select'
import { refreshSlider, setupSliders } from './ui/slider'
import { setupTabs } from './ui/tabs'
import { setupThemes } from './ui/theme'
import { setupTooltips } from './ui/tooltip'

const stillMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
// Types whose seed picks colors that no card of theirs holds
const PALETTE_LOCKS: readonly PlanetTypeId[] = ['evaporite', 'fungal', 'legacyStar']

// deadStar mirrors Lucy's seed in tsl/deadStar/presets.ts
const OPENING_SEEDS: Partial<Record<PlanetTypeId, number>> = { gasGiant1: 69420, pulsar: 69420, star: 6942069, deadStar: 21, fungal: 6942069, blackHole: 69420 }
const OPENING_PRESETS: Partial<Record<PlanetTypeId, string>> = { deadStar: 'lucy' }
const openingSeed = (type: PlanetTypeId): number => OPENING_SEEDS[type] ?? 1
const START_WORLD: SharedWorld = {
    ...defaultWorld('islands', openingSeed('islands')),
    ...(stillMotion.matches && { speed: 0 }),
}

const knobsFor = (type: PlanetTypeId, { pulsar, hole, gas, atmosphere, ash, flora, star, dead, buddy, group, ...knobs }: PlanetKnobs): PlanetKnobs => group ? systemCode().groupKnobs(group, knobs.rings ?? [], knobs) : {
    ...knobs,
    ...(canHaveAtmosphere(type) && atmosphere !== undefined && atmosphere !== defaultAtmosphere(type) && { atmosphere }),
    ...(type === 'pulsar' && pulsar && { pulsar }),
    ...(type === 'blackHole' && hole && { hole }),
    ...(type === 'gasGiant1' && gas && { gas }),
    ...(ashName(type) && ash && { ash }),
    ...(type === 'fungal' && flora && { flora }),
    ...(type === 'star' && star && { star }),
    ...(type === 'deadStar' && dead && { dead }),
    ...(isStarType(type) && buddy && { buddy }),
}

const cardCode: { star?: typeof import('./editor/starControls'), deadStar?: typeof import('./editor/deadControls'), blackHole?: typeof import('./editor/holeControls') } = {}
let groupCards: typeof import('./editor/companions') | null = null
const loadGroupCards = (): Promise<unknown> => import('./editor/companions').then((loaded) => { groupCards = loaded })
const loadType = (type: PlanetTypeId, rings?: readonly RingSpec[], group?: System): Promise<unknown> | null => {
    const coming = [
        loadPlanet(type, rings, group),
        type === 'blackHole' && !cardCode[type] ? import('./editor/holeControls').then((loaded) => { cardCode.blackHole = loaded }) : !isStarType(type) || cardCode[type] ? null
            : type === 'star' ? import('./editor/starControls').then((loaded) => { cardCode.star = loaded }) : import('./editor/deadControls').then((loaded) => { cardCode.deadStar = loaded }),
        !group || groupCards ? null : loadGroupCards(),
    ].filter((each) => each !== null)
    return coming.length ? Promise.all(coming) : null
}

interface Opened {
    world: SharedWorld | null
    problem: string | null
}

const STAR_OFFLINE = 'The star could not load. Check your connection, then try again.'
const WORLD_OFFLINE = 'That world could not load. Check your connection, then try again.'
const offlineNote = (type: PlanetTypeId): string => isStarType(type) ? STAR_OFFLINE : WORLD_OFFLINE
const DISK_OFFLINE = 'The disk could not load. Check your connection, then change the ring to try again.'

const openPayload = async (payload: string): Promise<Opened> => {
    const ready = (...coming: readonly (Promise<unknown> | null)[]): Promise<boolean> => Promise.all(coming).then(() => true, () => false)
    try {
        const needs = sharedNeeds(payload)
        if (needs && !await ready(loadType(needs.type), needs.group && isStarType(needs.type) ? loadGroups(needs.type) : null)) return { world: null, problem: offlineNote(needs.type) }
        const world = decodeShare(payload)
        const { celestialType, knobs } = world.recipe
        return await ready(loadType(celestialType, knobs?.rings, knobs?.group)) ? { world, problem: null } : { world: null, problem: knobs?.group ? STAR_OFFLINE : DISK_OFFLINE }
    } catch (error) {
        if (!(error instanceof ShareLinkError)) throw error
        console.info(`Link not opened: ${error.detail}`)
        return { world: null, problem: error.message }
    }
}

const openAddress = async (): Promise<Opened> => {
    const shared = readShareLink(location)
    if (!shared) return { world: START_WORLD, problem: null }
    if (shared.kind === 'world') return openPayload(shared.payload)
    const found = await lookupCode(shared.codes)
    return found.ok ? openPayload(found.payload) : { world: null, problem: openingMessage(found.reason, found.code ?? shared.codes[0]!) }
}

const liveDitherOf = (world: SharedWorld): DitherMode => world.framed ? world.liveDither : ditherModeOf(world.recipe)

const startPhase = (world: SharedWorld): number => world.framed && world.speed === 0 ? world.livePhase : world.recipe.body.phase

interface LinkSource {
    payload: () => string
    settled: () => Promise<void>
}

const wireCopyLink = (started: Promise<LinkSource>): void => {
    const actions = started.then(({ payload, settled }) => ({ ...createLinkActions(payload, () => location.href), settled }), () => {
        throw new Error('The planet never started, so there is no link to it yet. Reload to try again.')
    })
    actions.catch(() => {})
    setupCopyLink({
        button: $<HTMLButtonElement>('link-copy'),
        note: $('link-copy-note'),
        getLink: async () => {
            const { getLink, settled } = await actions
            await settled()
            return getLink()
        },
        getShortCode: async (link) => (await actions).getShortCode(link),
        shortCodes: shortCodesOn,
    })
}

let nextLightId = 1
const editorLight = (light: LightSource, id = nextLightId++): EditorLight => ({ ...light, id, locked: false })

const planetId = (planet: PlanetRuntime): PlanetTypeId => {
    const entry = Object.entries(PLANETS).find(([, metadata]) => metadata.name === planet.metadata.name)
    if (!entry) throw new Error(`unknown celestial body: ${planet.metadata.name}`)
    return entry[0] as PlanetTypeId
}

const liveBackdropRecipe = (mode: BackgroundMode, seed: number, phase: number): BackdropV2 => {
    const gradient = mode === 'Gradient' || mode === 'Stars on Gradient'
    const stars = mode === 'Stars' || mode === 'Stars on Gradient'
    return {
        base: gradient ? { kind: 'gradient', phase: ((phase % 1) + 1) % 1 } : { kind: 'transparent' },
        stars: stars ? { seed, density: 1, brightness: 1, starScale: 1, specialStarMix: 0.5 } : null,
    }
}

// The live view has no solid base, so a solid one shows only its stars
const backgroundModeForRecipe = (backdrop: BackdropV2): BackgroundMode => {
    const gradient = backdrop.base.kind === 'gradient'
    if (backdrop.stars) return gradient ? 'Stars on Gradient' : 'Stars'
    return gradient ? 'Gradient' : 'None'
}

// Larger targets push the heaviest fragment shaders past the 2 s GPU timeout.
const LIVE_TARGET_CAP = 2048
const NEW_LIGHT_COLORS = ['#ffffff', '#ff9a3c', '#4dd2ff'] as const
const NEW_LIGHT_POSITIONS: readonly (readonly [number, number])[] = [[-0.2, -0.2], [0.38, 0.16], [-0.2, 0.45]]
// Body units
const NEW_LIGHT_CLEARANCE = 0.1
// ms
const CODE_PATIENCE = 1500
// ms; see FIREFOX_WEBGPU_FLOOR in gpu.ts
const CANVAS_RESIZE_INTERVAL = 150
// s
const FIRST_PICTURE_LIMIT = 10

async function init(): Promise<LinkSource> {
    const stage = $('stage')
    const canvasStack = $('canvas-stack')
    const starCanvas = $<HTMLCanvasElement>('star-layer')
    const openingAddress = location.href
    const opening = openAddress()
    const seedInput = $<HTMLInputElement>('seed-value')

    let initialized = await initializeRenderer()
    let renderer = initialized.renderer
    // three.js can fall back to WebGL unprompted
    let rendererWasForced = initialized.forced || backendOf(renderer) === 'webgl'
    const configureRenderer = (candidate: WebGPURenderer): void => {
        // Palette colors are display values, so no sRGB encode
        candidate.outputColorSpace = LinearSRGBColorSpace
        candidate.setPixelRatio(1)
        candidate.setClearColor(0x000000, 0)
        completePipelines(candidate)
    }
    configureRenderer(renderer)

    let gpuGeneration = 0
    const cache = createPlanetCache()
    let warming: Promise<void> | null = null
    let gpuState = createGpuContext(renderer, backendOf(renderer), gpuGeneration)
    const gpu: GpuHost = { current: () => gpuState.context }
    const adoptRenderer = (next: WebGPURenderer): void => {
        cache.clear()
        warming = null
        gpuState.markLost()
        renderer = next
        gpuGeneration += 1
        gpuState = createGpuContext(renderer, backendOf(renderer), gpuGeneration)
        configureRenderer(renderer)
        canvas.replaceWith(renderer.domElement)
        canvas = renderer.domElement
        bufferWidth = 0
        bufferHeight = 0
        applyCanvasSize()
    }
    const camera = new PerspectiveCamera(75, 1, 0.1, 100000)
    camera.position.z = 1
    let liveView: LiveView = createLiveView(camera, cache.retire, (shown) => { followSpan(shown) })

    let world = START_WORLD
    // The frame and backdrop a composer session or link left; null when they match the live view
    let loadedScene: SceneRecipeV3 | null = null
    let seed = world.recipe.seed
    let backgroundSeed = seed
    let knobs = DEFAULT_KNOBS
    let look = DEFAULT_LOOK
    // Null on self-lit types, which keep `lights` for the next lit type.
    let standingLights: readonly LightSource[] | null = null
    let lights: readonly EditorLight[] = []
    // The star that the cards edit; the planet's type, seed, and palette stay the first star's
    let selected = 'a'
    const starUp = (worn = knobs): Body | null => worn.group ? worn.group.bodies.find(({ id }) => id === selected) ?? worn.group.bodies[0]! : null
    const typeUp = (): PlanetTypeId => starUp()?.type ?? planetId(planet)
    const seedUp = (): number => starUp()?.seed ?? seed
    const paletteUp = (): PaletteController => (knobs.group && planet.star?.stars?.palette(selected)) ?? planet.palette
    // A group's knobs hold no choice, so its star's stands in
    const keptBy = (type: StarTypeId, worn = knobs, body = starUp(worn)): AnyChoice => body?.type === type ? body.choice : keptChoice(type, worn)
    const choiceFor = (type: PlanetTypeId, worn = knobs, body = starUp(worn)): AnyChoice | undefined => !isStarType(type) ? undefined
        : modelOf(type).choiceOf(body ? { ...DEFAULT_KNOBS, [CHOICE_KEYS[type]]: keptBy(type, worn, body), rings: worn.rings?.filter(({ circles }) => circles === body.id) } : worn)
    const surfaceOf = (): Pick<PlanetKnobs, 'scale' | 'detail' | 'cover'> => {
        const body = starUp()
        const { scale, detail, cover } = body ? systemCode().shownOf(body) : knobs
        return { scale, detail, cover }
    }
    // Reset restores the palette of the star's class, which a reseed doesn't know.
    const paint = (body: PlanetRuntime, colors?: readonly Color[]): void => {
        const type = planetId(body)
        if (isStarType(type)) body.palette.rebase(standingOf(type, seed, choiceFor(type, knobs, knobs.group?.bodies[0] ?? null)).colors.map((hex) => Color.fromHex(hex)))
        body.palette.setColors(colors ?? body.palette.defaults())
    }
    const createStartPlanet = (): PlanetRuntime => {
        const { recipe } = world
        selected = 'a'
        loadedScene = world.framed ? recipe : null
        seed = recipe.seed
        backgroundSeed = recipe.backdrop.stars?.seed ?? seed
        knobs = recipe.knobs ?? DEFAULT_KNOBS
        look = recipe.look ?? DEFAULT_LOOK
        const type = recipe.celestialType
        // The cards clear True Color through an edit, which can't run while the page starts
        if (isStarType(type) && keptChoice(type, knobs).trueColor && recipe.palette.join().toLowerCase() !== standingOf(type, seed, choiceFor(type)).colors.join().toLowerCase()) {
            knobs = { ...knobs, [CHOICE_KEYS[type]]: undefined, ...choiceKnob(type, { ...keptChoice(type, knobs), trueColor: false }) }
        }
        const created = createPlanet(PLANETS[type].name, seed, knobs)
        // Started now so a failure reaches the build note.
        created.solid?.ready().catch(() => {})
        standingLights = created.lights?.get() ?? null
        lights = (lightsOf(recipe) ?? standingLights ?? [defaultLight([0, 0])]).map((light, index) => editorLight(light, lights[index]?.id))
        created.lights?.set(lights)
        created.setLook(look)
        created.pixels.value = recipe.pixels
        created.rotation.value = tiltRadians(recipe.body.rotation)
        created.setDither(liveDitherOf(world))
        created.star?.setRingClock(recipe.body.ringClock)
        created.updateTime(startPhase(world))
        paint(created, recipe.palette.flat().map(Color.fromHex))
        recipe.layers.forEach(({ visible }, index) => { created.setLayerVisible(index, visible) })
        return created
    }
    const onTime = await Promise.race([opening, new Promise<null>((resolve) => { window.setTimeout(resolve, CODE_PATIENCE, null) })])
    world = onTime?.world ?? START_WORLD
    let planet = createStartPlanet()
    loading.show('first')
    liveView.show(planet)
    let aberration = world.aberration
    liveView.setAberration(aberration)
    const safeBackground = (mode: BackgroundMode, backgroundSeed: number) => {
        try {
            const created = createBackground(mode, backgroundSeed, starCanvas)
            created.setAberration(aberration)
            return created
        } catch (error: unknown) {
            console.error('Background initialization failed; continuing with black.', error)
            return createBackground('None', backgroundSeed, starCanvas)
        }
    }
    let background = safeBackground(backgroundModeForRecipe(world.recipe.backdrop), backgroundSeed)

    let canvas = renderer.domElement
    let bufferWidth = 0
    let bufferHeight = 0
    let sizePending = false

    const exportWorkspace = $('export-workspace')
    const isComposing = (): boolean => !exportWorkspace.hidden
    const stageZoomBar = $('stage-zoom')
    const zoomOutButton = $<HTMLButtonElement>('zoom-out')
    const zoomInButton = $<HTMLButtonElement>('zoom-in')
    const zoomFitButton = $<HTMLButtonElement>('zoom-fit')
    const zoomResetButton = $<HTMLButtonElement>('zoom-reset')
    const zoomReadout = $('zoom-readout')
    const zoomToggle = $<HTMLButtonElement>('zoom-toggle')
    const zoomToggleValue = part(zoomToggle, 'value', HTMLElement)
    const syncZoomOverlay = (): void => { stageZoomBar.hidden = isComposing() }

    const stageZoom = createStageZoom({
        metrics: () => {
            const currentKnobs = planet.knobs()
            const currentSeed = planet.seed()
            const pixels = planet.pixels.value
            const cells = planet.star?.frameCells() ?? bodyFrameCells(planet.metadata, pixels, currentKnobs, currentSeed)
            const tiltDegrees = -planet.rotation.value * 180 / Math.PI
            return {
                extent: cells / Math.max(1, pixels),
                baseScale: liveFramingScale(planet.metadata, camera.aspect, currentKnobs, currentSeed),
                stageAspect: camera.aspect,
                frameCells: cells,
                bufferHeight,
                fitHalf: visibleSceneHalfExtents(
                    planet.metadata, pixels, currentKnobs, tiltDegrees,
                    (index) => planet.group.children[index]?.visible ?? true, currentSeed,
                ),
            }
        },
        reducedMotion: () => stillMotion.matches,
        held: () => sliding,
        onChange: (zoom, target, [min, max], { fitted: atFit, atDefault, resting, gliding }) => {
            liveView.setZoom(zoom, target, resting)
            const text = formatZoom(gliding ? target : zoom)
            if (zoomReadout.textContent !== text) zoomReadout.textContent = zoomToggleValue.textContent = text
            const atMin = target <= min + 1e-4
            const atMax = target >= max - 1e-4
            const active = document.activeElement
            zoomOutButton.disabled = atMin
            zoomInButton.disabled = atMax
            zoomFitButton.disabled = atFit
            zoomResetButton.disabled = atDefault
            const focusFallback = (candidates: readonly HTMLButtonElement[]): void => {
                candidates.find((button) => !button.disabled)?.focus()
            }
            // A button that disables itself drops keyboard focus.
            if (active === zoomOutButton && atMin) focusFallback([zoomInButton, zoomResetButton, zoomFitButton])
            else if (active === zoomInButton && atMax) focusFallback([zoomOutButton, zoomFitButton, zoomResetButton])
            else if (active === zoomFitButton && atFit) focusFallback([zoomResetButton, zoomInButton, zoomOutButton])
            else if (active === zoomResetButton && atDefault) focusFallback([zoomFitButton, zoomInButton, zoomOutButton])
        },
    })
    // Holds the stage's scale, or a drag of Distance would pump the picture
    let sliding = false
    document.addEventListener('pointerdown', ({ target }) => { sliding = target instanceof HTMLInputElement && target.type === 'range' }, true)
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { sliding = false }, true)
    // null on a planet and after a link, so the next picture doesn't glide from the last one
    let shownSpan: number | null = null
    const followSpan = (shown: PlanetRuntime): void => {
        const span = shown.star ? starSpan(shown.knobs()) : null
        const last = shownSpan
        shownSpan = span
        if (span !== null && last !== null && span !== last) stageZoom.glide(span / last)
    }
    zoomOutButton.addEventListener('click', () => { if (!isComposing()) stageZoom.step(-1) })
    zoomInButton.addEventListener('click', () => { if (!isComposing()) stageZoom.step(1) })
    zoomFitButton.addEventListener('click', () => { if (!isComposing()) stageZoom.fit() })
    zoomResetButton.addEventListener('click', () => { if (!isComposing()) stageZoom.reset() })
    zoomToggle.addEventListener('click', () => { zoomToggle.ariaExpanded = String(zoomToggle.ariaExpanded !== 'true') })
    syncZoomOverlay()

    const syncBody = (): void => {
        const limit = gpu.current().textureLimit
        liveView.syncBody(Math.min(LIVE_TARGET_CAP, limit), bufferWidth, bufferHeight, limit)
        stageZoom.syncMetrics()
    }
    const applyCanvasSize = (): void => {
        // Resizing clears the canvas, and the live loop can't reblit while an export holds the queue.
        if (gpu.current().queue.busy()) {
            sizePending = true
            return
        }
        const w = stage.clientWidth
        const h = stage.clientHeight
        if (w === 0 || h === 0) return
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        const ratio = window.devicePixelRatio || 1
        const limit = gpu.current().textureLimit
        const fit = Math.min(1, limit / Math.max(w * ratio, h * ratio))
        const nextWidth = Math.max(1, Math.round(w * ratio * fit))
        const nextHeight = Math.max(1, Math.round(h * ratio * fit))
        if (nextWidth !== bufferWidth || nextHeight !== bufferHeight) {
            renderer.setSize(nextWidth, nextHeight, false)
            bufferWidth = nextWidth
            bufferHeight = nextHeight
        }
        syncBody()
        background.resize(w, h, planet.pixels.value)
    }
    const canvasResize = createThrottle(applyCanvasSize, CANVAS_RESIZE_INTERVAL)
    const resize = (): void => { canvasResize.request() }
    new ResizeObserver(resize).observe(stage)
    // Android keyboards can resize the visual viewport without firing the observer.
    window.visualViewport?.addEventListener('resize', resize)
    // Zoom changes devicePixelRatio, which no ResizeObserver content box reports.
    window.addEventListener('resize', resize)

    canvasStack.appendChild(canvas)
    applyCanvasSize()
    background.update(0, 0)

    const presentFirstFrame = async (candidate: WebGPURenderer): Promise<void> => {
        let timer = 0
        const late = new Promise<never>((_, reject) => {
            if (backendOf(candidate) === 'webgl') return
            let seconds = 0
            timer = window.setInterval(() => {
                if (!document.hidden) seconds += 1
                if (seconds === FIRST_PICTURE_LIMIT) reject(new Error('The first shaders took too long to build.'))
            }, 1000)
        })
        try {
            // During recovery, a type change can start another batch before anything draws.
            do await Promise.race([liveView.build(candidate), late])
            while (!liveView.render(candidate))
        } finally {
            window.clearInterval(timer)
        }
        // The loss handler isn't installed yet, so a loss here goes to the fallback.
        await Promise.race([new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve() }) }), deviceLoss(candidate)])
    }

    const presentOrFallBack = async (beforeWebGL: () => void): Promise<void> => {
        try {
            await presentFirstFrame(renderer)
            console.info(`First frame presented with ${backendOf(renderer)}.`)
        } catch (error: unknown) {
            if (rendererWasForced) throw error
            console.info('First WebGPU frame failed or stalled; rebuilding with forced WebGL.', error)
            if (document.getElementById('stage-placeholder')) loading.show('fallback')
            gpuState.markLost()
            renderer.dispose()
            beforeWebGL()
            adoptRenderer(await initializeForcedWebGL())
            rendererWasForced = true
            await presentFirstFrame(renderer)
            console.info('First frame presented with forced WebGL after WebGPU first-frame failure.')
        }
    }

    await presentOrFallBack(() => {
        liveView.dispose()
        liveView = createLiveView(camera, cache.retire, followSpan)
        liveView.setAberration(aberration)
        liveView.setZoom(stageZoom.current(), stageZoom.target(), stageZoom.resting())
        planet = createStartPlanet()
        liveView.show(planet)
    })
    loading.show(null)
    $('stage-placeholder').remove()
    const linkNote = $('link-note')
    const showLinkNote = (text: string | null): void => {
        $('link-note-text').textContent = text ?? ''
        linkNote.hidden = text === null
    }
    $('link-note-close').addEventListener('click', () => { showLinkNote(null) })
    showLinkNote(onTime ? onTime.problem : 'Looking up that planet…')

    canvasStack.style.touchAction = 'none'
    // A multiple of the pulsar's LIVE_LOOP and CALM_LOOP (tsl/pulsar/motion.ts) and of every stillSpan
    const PHASE_WRAP = 1_000

    const presentedScale = (rect: DOMRect): StageScale => {
        const shown = liveView.presented()
        if (shown) return planetScaleOnStage(rect, shown.baseScale, shown.zoom, shown.aspect)
        return planetScaleOnStage(rect, liveFramingScale(planet.metadata, camera.aspect, planet.knobs(), planet.seed()), stageZoom.current(), camera.aspect)
    }
    // No y flip: the shaders use Godot's y-down UVs.
    const quadUvFromPointer = (point: { readonly clientX: number, readonly clientY: number }): { x: number, y: number } | null => {
        const rect = canvas.getBoundingClientRect()
        return pointerToBodyUv(point.clientX, point.clientY, rect, presentedScale(rect))
    }
    const toStage = (position: readonly [number, number], axis?: 0 | 1, scaleOverride?: StageScale): [number, number] => {
        const rect = canvas.getBoundingClientRect()
        return clampBodyLocalToStage(position, rect, scaleOverride ?? presentedScale(rect), axis)
    }
    const onStage = (position: readonly [number, number], axis?: 0 | 1): [number, number] => snapLight(toStage(position, axis))
    // Never tighter than the default zoom, or a key press while zoomed in pulls a light inward
    const onStageForKeys = (position: readonly [number, number], axis?: 0 | 1): [number, number] => {
        const rect = canvas.getBoundingClientRect()
        const shown = liveView.presented()
        const activeShown = shown?.planet === planet ? shown : null
        const baseScale = activeShown ? activeShown.baseScale : liveFramingScale(planet.metadata, camera.aspect, planet.knobs(), planet.seed())
        const aspect = activeShown ? activeShown.aspect : camera.aspect
        const zoom = Math.min(DEFAULT_ZOOM, activeShown ? activeShown.zoom : stageZoom.current())
        return snapLight(toStage(position, axis, planetScaleOnStage(rect, baseScale, zoom, aspect)))
    }

    const dragLight = (id: number, uv: { x: number, y: number }): void => {
        const position = onStage(lightUvToBodyLocal([uv.x, uv.y]))
        setLights(lights.map((light) => light.id === id ? { ...light, position } : light))
    }
    const nearestLight = (uv: { x: number, y: number }): number | null => {
        const free = lights.filter((light) => !light.locked)
        const shining = new Set(effectiveLights(free).map(({ light }) => light))
        const lit = free.filter((light) => shining.has(light))
        // A light beyond the stage counts from its edge, so a narrowed window can reach it
        const away = ({ position }: EditorLight): number => {
            const [x, y] = toStage(position)
            return Math.hypot(x + 0.5 - uv.x, y + 0.5 - uv.y)
        }
        return (lit.length > 0 ? lit : free).sort((a, b) => away(a) - away(b))[0]?.id ?? null
    }

    // 0.1 is 1×, one surface wrap per 25 s
    let speed = 0
    // A star runs on a separate clock, so the slider holds the other types' speed.
    const phaseSpeed = (): number => planet.phasePerSecond ? STANDING_SPEED : speed
    // Godot's seconds, wrapped at PHASE_WRAP for float precision
    let phase = 0
    let trailing: PlanetRuntime | null = null
    // 0 under a hand, 1 at Rotation's full pace
    let freed = 1
    // The latest live spin or composer edit, which framed links and stills carry
    let sharedPhase = 0
    let last = -1

    // Whole degrees
    let tilt = 0
    interface Posed { readonly tilt: number, readonly tip: number, readonly pivot: number }
    // The pose on screen while a hand or a coast turns the body; null at rest
    let turning: Posed | null = null
    // The star that they turn, in a group; null for the whole orbit
    let turned: string | null = null
    const poseOf = (id: string | null): Posed => {
        const body = id === null ? null : knobs.group?.bodies.find((each) => each.id === id)
        return body ? systemCode().shownOf(body) : { tilt, tip: knobs.tip, pivot: knobs.pivot }
    }
    const poseShown = (): Posed => turning ?? poseOf(turned)
    const followTurn = (next: Posed): void => {
        turning = next
        const [wholeTilt, wholePivot] = [next.tilt, next.pivot].map((degrees) => wrapDegrees(Math.round(degrees))) as [number, number]
        const wholeTip = planet.solid ? wrapDegrees(Math.round(next.tip)) : wholeDegrees(next.tip)
        const old = poseOf(turned)
        if (wholeTilt === old.tilt && wholeTip === old.tip && wholePivot === old.pivot) return
        if (turned !== null) knobs = { ...knobs, group: systemCode().withHand(knobs.group!, turned, { tilt: wholeTilt, tip: wholeTip, pivot: wholePivot }) }
        else {
            tilt = wholeTilt
            knobs = { ...knobs, tip: wholeTip, pivot: wholePivot }
            stageZoom.syncMetrics()
        }
        syncPose()
        companions?.sync()
        ringCard.sync()
    }
    /* Whether the phase falls; at Rotation 0, a black hole keeps its last way */
    const turnsBack = (): boolean => speed > 0 || (speed === 0 && planet.metadata === PLANETS.blackHole && holeCode().holeOf(seed, knobs).back)
    const drawTurn = (): void => {
        if (turned !== null) return planet.star!.stars!.turn(turning)
        syncTilt()
        applyKnobs(false)
    }
    const turnSolid = (dx: number, dy: number): void => {
        if (!planet.solid || poseLock.locked()) return
        const { roll, pitch, yaw } = planet.solid.drag(dx, dy)
        followTurn({ tilt: roll, tip: pitch, pivot: yaw })
        syncTilt()
    }
    // Unsettled, so a turn that ends at Tip 0 keeps its shaders
    const restBody = (): void => {
        setKnobs({}, false)
        starShell.refresh()
        sharedPhase = linkPhase()
        commitAddress()
    }
    /* The caller sets the knobs next */
    const cancelTurn = (): void => {
        gestures.cancel()
        planet.trail?.reset()
        turning = turned = null
        planet.star?.stars?.hold(null)
        syncTilt()
    }
    const endTurn = (): void => {
        const turned = gestures.held() === 'spin' || gestures.coasting()
        gestures.cancel()
        planet.trail?.reset()
        if (turned) restBody()
    }

    const erupt = (at: QuadPoint | null): void => { planet.star?.erupt(at, starUp()?.id) }
    const starAt = (at: QuadPoint, touch: boolean): string | null => planet.star?.stars?.at(at, (touch ? 22 : 8) / Math.max(1, presentedScale(canvas.getBoundingClientRect()).x)) ?? null
    // CSS px, so a click on a small star doesn't turn it
    const STAR_SLOP = 4

    const gestures = setupStageGestures({
        stack: canvasStack,
        planet: () => planet,
        uvAt: quadUvFromPointer,
        canDrag: () => liveView.presented()?.planet === planet,
        grab: (uv, touch) => {
            if (!knobs.group) return 0
            const next = starAt(uv, touch)
            if (next !== turned) {
                if (turning) {
                    gestures.stopSpin()
                    restBody()
                }
                turned = next
                planet.star!.stars!.hold(next)
            }
            return STAR_SLOP
        },
        pose: () => turned === null ? poseShown() : planet.star!.stars!.pose(turned),
        // A partner's pull bends the pose that a hand sets, so such a star only spins
        poseHeld: () => {
            if (turned !== null) return locksFor(turned)('pose') || planet.star!.stars!.pose(turned).yields > 0
            if (knobs.group) return companions?.locks.pose.locked() ?? false
            const [low, high] = tipLimits(planetId(planet))
            return poseLock.locked() || low === high
        },
        turnsAsDisc: () => planet.turnsAsDisc,
        tipLimits: () => tipLimits(planetId(planet)),
        turnPhase: (delta) => {
            if (planet.star || planet.byPivot) {
                const shown = poseShown()
                followTurn({ ...shown, pivot: shown.pivot + delta })
                drawTurn()
            } else {
                phase = (phase + delta + PHASE_WRAP) % PHASE_WRAP
                // A hand turns the planet, not its pulse
                if (!stillMotion.matches) planet.pulse?.(turnsBack(), speed > 0 ? delta : -delta)
            }
        },
        turnSolid,
        setPose: (next) => {
            followTurn({ ...poseShown(), ...next })
            // Where a drag turns Pivot, turnPhase always follows and draws both
            if (!planet.star && !planet.byPivot) drawTurn()
        },
        coasts: () => !(knobs.group && stillMotion.matches),
        loose: () => {
            const whole = poseOf(turned)
            return turning !== null && !stillMotion.matches && (turning.tilt !== whole.tilt || turning.tip !== whole.tip || turning.pivot !== whole.pivot)
        },
        settle: (kept) => {
            if (!turning) return
            const near = (from: number, to: number): number => to + (wrapDegrees(from - to + 180) - 180) * kept
            const whole = poseOf(turned)
            turning = { tilt: near(turning.tilt, whole.tilt), tip: near(turning.tip, whole.tip), pivot: near(turning.pivot, whole.pivot) }
            drawTurn()
        },
        spun: () => {
            sharedPhase = linkPhase()
            scheduleAddress()
        },
        rest: restBody,
        pickLight: nearestLight,
        moveLight: dragLight,
        showDragged: (id) => { lightCards.setDragged(id) },
        commit: () => { commitAddress() },
        tap: (uv, touch) => {
            const id = starAt(uv, touch)
            if (id !== null) selectStar(id)
        },
        doubleTap: erupt,
        pinchZoom: (factor) => { if (!isComposing()) stageZoom.pinch(factor) },
        pinchEnd: () => { if (!isComposing()) stageZoom.pinchEnd() },
    })

    let safariGestureActive = false
    let lastGestureEndMs = -Infinity
    let lastGestureScale = 1
    const clearSafariGesture = (): void => {
        safariGestureActive = false
        lastGestureScale = 1
    }

    stage.addEventListener('wheel', (event) => {
        if (isComposing() || event.deltaY === 0) return
        event.preventDefault()
        if (isDuplicateGestureWheel(event.ctrlKey, safariGestureActive || gestures.pinching(), event.timeStamp, lastGestureEndMs)) return
        stageZoom.wheel(event.deltaY, event.deltaMode, event.ctrlKey)
    }, { passive: false })

    // Safari fires both gesture events and Ctrl-wheel for one pinch, so gesture events win.
    const gestureScaleOf = (event: Event): number | null => {
        const scale = 'scale' in event ? (event as Event & { scale: unknown }).scale : null
        return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : null
    }
    stage.addEventListener('gesturestart', (event) => {
        if (isComposing()) return
        event.preventDefault()
        safariGestureActive = true
        lastGestureScale = gestureScaleOf(event) ?? 1
        if (gestures.coasting()) endTurn()
    }, { passive: false })
    stage.addEventListener('gesturechange', (event) => {
        if (isComposing()) return
        event.preventDefault()
        safariGestureActive = true
        if (gestures.pinching()) return
        const scale = gestureScaleOf(event)
        if (scale === null) return
        const factor = scale / lastGestureScale
        lastGestureScale = scale
        stageZoom.pinch(factor)
    }, { passive: false })
    stage.addEventListener('gestureend', (event) => {
        const wasActive = safariGestureActive
        clearSafariGesture()
        lastGestureEndMs = event.timeStamp
        if (!wasActive || isComposing() || gestures.pinching()) return
        stageZoom.pinchEnd()
    })
    window.addEventListener('blur', clearSafariGesture)

    const fpsOut = $('fps')
    let fpsFrames = 0
    let fpsSince = -1

    const buildNote = $('build-note')
    let pendingStyle: StyleId | undefined
    let drawing = false
    const syncBuildNote = (): void => {
        const state = planet.solid?.state() ?? 'ready'
        const note = state === 'failed' ? BUILD_ERROR : ''
        if (buildNote.textContent !== note) buildNote.textContent = note
        buildNote.hidden = note === ''
        const key: LoadingKey | null = note || liveView.failed() ? null
            : state === 'building' ? 'asteroid'
            : drawing || rolling || typeSelect.value !== planet.metadata.name ? pendingStyle ?? 'planet'
            : planet.ring?.shadowPending() ? 'shadow' : null
        loading.show(key)
    }

    const showShaderNote = (failed: boolean): void => {
        let note = document.getElementById('shader-status')
        if (!failed) {
            note?.remove()
            return
        }
        if (note) return
        note = document.createElement('p')
        note.id = 'shader-status'
        note.className = 'stage-note stage-note--danger ui-frame'
        note.setAttribute('role', 'status')
        note.textContent = `This ${planet.star ? 'star' : 'planet'}'s shaders failed to build on this device.`
        $('stage-notes').appendChild(note)
    }

    const placeBuddyLabel = createBuddyLabel($('buddy-label'), stage)
    let buddyAway = false
    const syncBuddy = (): void => {
        const place = liveView.presented()?.planet === planet ? planet.star?.buddy() ?? null : null
        const scale = place ? presentedScale(canvas.getBoundingClientRect()) : { x: 0, y: 0 }
        placeBuddyLabel(place, scale, planet.pixels.value)
        // The hint must not flash mid-ease
        if (!stageZoom.resting()) return
        const away = place !== null && isCropped(place, scale, planet.pixels.value, stage)
        if (away === buddyAway) return
        buddyAway = away
        starShell.refresh()
    }

    const markStar = (): void => {
        if (companions?.mark.showing()) companions.mark.place(liveView.presented()?.planet === planet ? planet.star?.stars?.spot(selected) ?? null : null, presentedScale(canvas.getBoundingClientRect()))
    }

    // Empty forces the next draw
    let drawn: readonly unknown[] = []
    let drawnTarget: readonly unknown[] = []

    const animate = (timeMs: number): void => {
        const t = timeMs / 1000
        if (gpu.current().queue.busy() || isComposing()) {
            loading.show(null)
            last = t
            fpsFrames = 0
            fpsSince = -1
            drawn = []
            drawnTarget = []
            return
        }
        if (sizePending) {
            sizePending = false
            applyCanvasSize()
        }
        if (fpsSince < 0) fpsSince = t
        else if (t - fpsSince >= 0.25) {
            fpsOut.textContent = `FPS: ${Math.round(fpsFrames / (t - fpsSince))}`
            fpsFrames = 0
            fpsSince = t
        }
        fpsFrames += 1
        const dt = last < 0 ? 0 : Math.min(t - last, 0.1)
        last = t
        const held = gestures.held()
        freed = held === 'spin' ? 0 : freed > 0.999 ? 1 : 1 - (1 - freed) * Math.exp(-dt / COAST)
        // Negated from Godot's, so a right drag moves the surface right.
        const rate = planet.phasePerSecond?.() ?? -speed / 0.1 * planet.phaseRate * freed
        const before = phase
        // Rounded at rest, so a paused planet and its link match.
        phase = rate === 0 && held === null && !gestures.coasting() ? linkSteps(phase) : (phase + dt * rate + PHASE_WRAP) % PHASE_WRAP
        gestures.advance(dt)
        // The rest of Rotation 0.1's pace, so a pulse neither speeds up nor slows with the turn
        planet.pulse?.(turnsBack(), stillMotion.matches ? 0 : dt * (planet.phaseRate - Math.abs(rate)))
        // A cached planet can come back with the trail of an old drag
        if (trailing !== planet) planet.trail?.reset()
        trailing = planet
        if (planet.trail && dt > 0) {
            const moved = (phase - before + 1.5 * PHASE_WRAP) % PHASE_WRAP - PHASE_WRAP / 2
            const pace = held === 'spin' ? gestures.turnPace() : moved / dt
            planet.trail.step(dt, pace / (Math.abs(speed / 0.1) || 1), held === 'spin' || gestures.coasting(), speed === 0 || freed === 1)
        }
        stageZoom.advance(dt)
        planet.star?.advance(dt, gestures.pace())
        planet.updateTime(phase)
        background.update(t, dt)
        const targetInputs = [renderer, planet, planet.revision(), planet.pixels.value, planet.rotation.value, phase, liveView.bodyRevision()]
        const sameTarget = targetInputs.length === drawnTarget.length && targetInputs.every((input, index) => input === drawnTarget[index])
        const inputs = [...targetInputs, liveView.revision()]
        if (inputs.length === drawn.length && inputs.every((input, index) => input === drawn[index])) {
            syncBuildNote()
            warmWhenIdle(timeMs)
            return
        }
        try {
            drawing = !liveView.render(renderer, !sameTarget)
            if (!drawing) {
                pendingStyle = undefined
                drawn = inputs
                drawnTarget = targetInputs
                syncBuddy()
                markStar()
            }
        } catch (error: unknown) {
            console.error('The live view failed to draw; the next frame tries again.', error)
        }
        showShaderNote(liveView.failed())
        syncBuildNote()
        warmWhenIdle(timeMs)
    }

    // Wrapped in whole steps, because a float wrap leaves residue
    const linkSteps = (value: number): number => Math.round(value * 1e4) % (PHASE_WRAP * 1e4) / 1e4
    const linkPhase = (): number => linkSteps(phase + (planet.star?.place().phase ?? 0))

    const syncAnimationLoop = (): void => {
        if (recovering) {
            renderer.setAnimationLoop(null)
            return
        }
        if (document.hidden) endTurn()
        renderer.setAnimationLoop(document.hidden ? null : animate)
        if (!document.hidden) {
            last = -1
            drawn = []
            drawnTarget = []
            fpsFrames = 0
            fpsSince = -1
        }
    }

    let recoveryAttempted = false
    let recovering = false
    const showRendererMessage = (message: string): void => {
        let output = document.getElementById('renderer-status')
        if (!output) {
            output = document.createElement('p')
            output.id = 'renderer-status'
            output.className = 'stage-note stage-note--danger ui-frame'
            output.setAttribute('role', 'alert')
            $('stage-notes').appendChild(output)
        }
        output.textContent = message
    }

    const installDeviceLossHandler = (): void => {
        const watched = renderer
        onDeviceLoss(watched, (info): void => {
            // Disposing a lost renderer can report another loss.
            if (recovering || watched !== renderer) return
            endTurn()
            renderer.setAnimationLoop(null)
            gpuState.markLost()
            loading.show(null)
            console.error(`WebGPU device lost: ${info.message}`, info.originalEvent)
            if (recoveryAttempted) {
                recovering = true
                showRendererMessage('The graphics device was lost again. Reload the page to retry.')
                return
            }
            recoveryAttempted = true
            recovering = true
            showRendererMessage('The graphics device was lost. Attempting to recover…')
            void (async () => {
                try {
                    watched.dispose()
                    initialized = rendererWasForced ? { renderer: await initializeForcedWebGL(), forced: true } : await initializeRenderer()
                    adoptRenderer(initialized.renderer)
                    rendererWasForced = initialized.forced || backendOf(renderer) === 'webgl'
                    await presentOrFallBack(() => {})
                    installDeviceLossHandler()
                    document.getElementById('renderer-status')?.remove()
                    recovering = false
                    syncAnimationLoop()
                    composer?.resetPreview()
                } catch (error: unknown) {
                    recovering = true
                    renderer.setAnimationLoop(null)
                    showRendererMessage('Graphics recovery failed. Reload the page to retry.')
                    console.error(error)
                }
            })()
        })
    }
    installDeviceLossHandler()
    document.addEventListener('visibilitychange', syncAnimationLoop)
    syncAnimationLoop()

    const typeSelect = $<HTMLSelectElement>('planet-type')
    const typeOptions = (legacy: boolean): HTMLOptionElement[] => PLANET_FACTORIES
        .filter(({ metadata }: { metadata: PlanetValues }) => (metadata.legacy ?? false) === legacy)
        .map(({ metadata }) => new Option(metadata.name, metadata.name))
    const legacyTypes = document.createElement('optgroup')
    legacyTypes.label = 'Legacy'
    legacyTypes.append(...typeOptions(true))
    typeSelect.replaceChildren(...typeOptions(false), document.createElement('hr'), legacyTypes)
    const backgroundSelect = $<HTMLSelectElement>('background-mode')

    const followLiveBackdrop = (modeChanged: boolean): void => {
        if (!loadedScene) return
        const { stars } = loadedScene.backdrop
        const backdrop = modeChanged ? liveBackdropRecipe(background.mode, backgroundSeed, 0)
            : stars ? { ...loadedScene.backdrop, stars: { ...stars, seed: backgroundSeed } } : loadedScene.backdrop
        loadedScene = { ...loadedScene, backdrop }
        dropPlainScene()
    }

    backgroundSelect.addEventListener('change', () => {
        const outgoing = background
        background = safeBackground(backgroundSelect.value as BackgroundMode, backgroundSeed)
        outgoing.dispose()
        background.resize(stage.clientWidth, stage.clientHeight, planet.pixels.value)
        followLiveBackdrop(true)
    })

    const pixelsInput = $<HTMLInputElement>('pixels')
    const pixelsNumber = $<HTMLInputElement>('pixels-number')
    const pixelPresets = $('pixel-presets')
    const tiltInput = $<HTMLInputElement>('tilt')
    const tipInput = $<HTMLInputElement>('tip')
    const pivotInput = $<HTMLInputElement>('pivot')
    const ditherInput = segmentField($('dither'))
    const lookInputs = { drama: $<HTMLInputElement>('drama'), tintStrength: $<HTMLInputElement>('tint-strength'), highlight: $<HTMLInputElement>('highlight') }
    const atmosphereInput = $<HTMLInputElement>('atmosphere')
    const atmosphereTip = $('atmosphere-tip')
    const ashInput = $<HTMLInputElement>('ash-on')
    const ashInputs = ASH_SLIDERS.map((key) => [key, $<HTMLInputElement>(`ash-${key}`)] as const)
    const effectiveAsh = (): AshSettings => ({ ...seededAsh(planetId(planet), seed), ...knobs.ash })
    let heldAsh: Partial<AshSettings> = {}
    let lockedAsh: Partial<Record<PlanetTypeId, AshSettings>> = {}
    const capsInput = $<HTMLInputElement>('caps')
    const capSizeInput = $<HTMLInputElement>('cap-size')
    const kindInputs = [1, 2, 3].map((slot) => $<HTMLSelectElement>(`cap-kind-${slot}`))
    const groundInput = $<HTMLSelectElement>('ground-look')
    const hazeInput = $<HTMLInputElement>('haze')
    const thicknessInput = $<HTMLInputElement>('thickness')
    const growthInput = $('growth')
    const scaleInput = $<HTMLInputElement>('scale')
    const detailInput = $<HTMLInputElement>('detail')
    const coverInput = $<HTMLInputElement>('cover')
    const ringRollInput = $<HTMLInputElement>('ring-roll')
    const ringPitchInput = $<HTMLInputElement>('ring-pitch')
    const poseInputs = { roll: $<HTMLInputElement>('roll'), pitch: $<HTMLInputElement>('pitch'), yaw: $<HTMLInputElement>('yaw') }
    // Set by a flip of Atmosphere; rerolls keep it until a type change or a link
    let atmosphereHeld = false
    // Kept across types that can't have one
    let lockedAtmosphere: boolean | null = null
    const poseLock = createSectionLock($('sec-pose'), () => { syncPose() })
    const terrainLock = createSectionLock($('sec-terrain'), (locked) => {
        const type = planetId(planet)
        lockedAtmosphere = locked ? (canHaveAtmosphere(type) ? atmosphereActive(type, knobs) : null) : null
        lockedAsh = locked && ashName(type) ? { [type]: effectiveAsh() } : {}
        if (!locked && type !== 'fungal') knobs = { ...knobs, flora: undefined }
        syncKnobs()
    })
    const motionLock = createSectionLock($('sec-motion'), () => {})
    const paletteLock = createSectionLock($('sec-palette'), (locked) => {
        if (locked) paletteLocked.add(planetId(planet))
        else {
            paletteLocked.delete(planetId(planet))
            if (followAtmosphere()) commitAddress()
        }
        layerList.showColors()
    })
    const syncPaletteLock = (): void => {
        const type = planetId(planet)
        $('sec-palette').querySelector<HTMLElement>('[data-part="lock"]')!.hidden = !PALETTE_LOCKS.includes(type)
        paletteLock.set(paintLocked())
        layerList.showColors()
    }
    const coverReset = $<HTMLButtonElement>('cover-reset')
    const coverState = $('cover-state')
    const coverTip = $('cover-tip')
    const caToggle = $<HTMLInputElement>('ca-toggle')
    const onEdit: OnEdit = (finished) => {
        keepPaint()
        followAtmosphere()
        followRing()
        pulsarControls.refresh()
        gasControls.refresh()
        holeCards?.refresh()
        starShell.refresh()
        syncCompanions()
        if (finished) commitAddress()
        else scheduleAddress()
    }
    const picker = setupColorPicker($('color-picker'))
    const layerList = createLayerList({
        picker, planet: () => planet, palette: paletteUp, metadata: () => PLANETS[typeUp()], onEdit,
        onVisibilityChange: stageZoom.syncMetrics,
        colorsLocked: () => paintLocked(),
        atmosphereShown: () => atmosphereActive(planetId(planet), knobs),
        setAshVisible: (visible) => editAsh({ hidden: !visible }),
        eyes: () => !knobs.group,
        starSlots: () => {
            const type = typeUp()
            if (type === 'blackHole') return { names: holeCode().SLOTS, unused: holeCode().unusedSlots(holeCode().holeOf(seed, knobs)) }
            if (!isStarType(type)) return null
            const { slots, unused, rest } = modelOf(type)
            const id = starUp()?.id
            return { names: slots, unused: unused(rest(seedUp(), choiceFor(type)), knobs.rings?.some((ring) => ring.on && isDisk(ring) && (!id || ring.circles === id)) ?? false) }
        },
    })
    const lightCards = createLightCards({
        picker, onEdit,
        lights: () => lights,
        setLights: (next) => { setLights(next) },
        onStage: onStageForKeys,
        quickPicks: () => activePalette().map((color) => color.toHex()),
        ditherOff: () => ditherInput.value === 'off',
    })

    // Rings edited or rerolled, which can match the seed's exactly
    const handPlaced = new WeakSet<RingSpec>()
    const keepHands = (from: readonly RingSpec[], to: readonly RingSpec[]): readonly RingSpec[] => {
        to.forEach((ring) => { if (from.some((one) => handPlaced.has(one) && one.seed === ring.seed && one.style === ring.style)) handPlaced.add(ring) })
        return to
    }
    const newRing = (index: number): RingSpec => {
        const type = typeUp()
        const star = isStarType(type) ? modelOf(type) : null
        const id = starUp()?.id
        return !id && star?.addsDisk(star.rest(seed, star.choiceOf(knobs))) && !knobs.rings?.some(isDisk) ? standingDisk(type, seed, paletteHex(), choiceFor(type))
            : { ...seededRing(seedUp(), index, hexesOf(paletteUp()), type), ...(id && { circles: id }) }
    }
    /* The selected star without a ring, and the first one for a ring around everyone */
    const starUnder = (ring: RingSpec | undefined): Body | null =>
        !ring || !knobs.group ? starUp() : knobs.group.bodies.find(({ id }) => id === ring.circles) ?? knobs.group.bodies[0]!
    const wearer = (ring: RingSpec | undefined) => {
        const body = starUnder(ring)
        const type = planetId(planet)
        return body ? { ...body, palette: restingColors(body) } : { type, seed, choice: choiceFor(type), palette: paletteHex() }
    }
    const bringDisk = (): void => {
        loadPlanet(planetId(planet), knobs.rings)?.then(() => { showLinkNote(null); setKnobs({}) }, () => { if (knobs.rings?.some(isDisk)) showLinkNote(DISK_OFFLINE) })
    }
    const ringCard = createRingCards({
        picker, onEdit,
        rings: () => knobs.rings ?? [],
        setRings: (rings, settled) => {
            for (const ring of rings) if (!knobs.rings?.includes(ring)) handPlaced.add(ring)
            const changed = rings.find((ring, i) => ring.on && (!knobs.rings?.[i]?.on || ring.style !== knobs.rings[i]?.style))?.style
            if (changed) pendingStyle = changed
            // Tilting a ring until it crosses another can start a build too.
            else if (!drawing || !rings.some((ring) => ring.on)) pendingStyle = rings.find((ring, i) => ring.on && ring !== knobs.rings?.[i])?.style
            // A ring that moves to another star joins that star's clock
            if (knobs.group && rings.some((ring, i) => ring.circles !== knobs.rings?.[i]?.circles)) rings = keepHands(rings, systemCode().settleRings(knobs.group, rings))
            const first = rings[0]
            const flat = !knobs.group && !knobs.rings?.length && first?.equatorial && Math.abs(knobs.tip) < 8 && !poseLock.locked() && planet.solid === undefined
            const cover = planet.cover()
            if (flat) gestures.stopSpin()
            setKnobs({ rings: rings.length ? rings : undefined, ...(flat && { tip: isDisk(first) ? Math.round(offEdge(knobs.tip)) : first.pitch }) }, settled, syncBody)
            // Debris scars a White Dwarf
            if (planet.cover() !== cover) {
                if (terrainLock.locked()) setKnobs({ cover }, settled)
                moveKnobs()
            }
            if (flat) syncPose()
            if (settled) layerList.showColors()
            // Bend Light needs something to bend
            if (settled && planetId(planet) === 'blackHole') holeCards?.sync(true)
            bringDisk()
        },
        size: () => {
            if (!knobs.group) return { ...hostBody(planet.metadata, planet.pixels.value, knobs, seed), pixels: planet.pixels.value }
            return groupRings(knobs.group, knobs.rings!, planet.pixels.value).at(-1)!.host
        },
        standingDisk: (look, ring) => {
            const { type, seed: from, palette, choice } = wearer(ring)
            const circles = ring?.circles ?? starUp()?.id
            return { ...standingDisk(type, from, palette, choice, look), ...(circles && { circles }) }
        },
        frame: (ring) => bodyFrameCells(planet.metadata, planet.pixels.value, { ...knobs, rings: ring && [ring] }, seed),
        host: (ring) => ring && knobs.group && ring.circles === EVERYONE ? 'orbit' : planet.star ? 'star' : planetId(planet) === 'blackHole' ? 'hole' : planet.ring ? 'planet' : null,
        horizons: () => holeCode().HOLE_WIDTH / holeCode().holeOf(seed, knobs).size,
        places: (index) => knobs.group && companions ? companions.places(index) : null,
        missing: (index) => knobs.group && companions ? companions.missing(index) : null,
        // On the plane of what it circles, which can lean away from the orbit
        tip: (ring) => {
            const host = ring && ring.circles !== EVERYONE ? starUnder(ring) : null
            return host ? Math.round(planet.star!.stars!.pose(host.id).tip) : knobs.tip
        },
        planetBack: () => phaseSpeed() > 0 || (speed === 0 && turnsBack()),
        isSeeded: (ring) => !knobs.group && seededRingMatches.has(ring) || ring.colors.join() === seededRingColors(ringBasis.seed, ringBasis.palette).join(),
        newRing,
        seededColors: (ring) => {
            const { seed: from, palette } = wearer(ring)
            return seededRingColors(from, palette)
        },
        onLock: (locked) => { if (!locked && followRing()) commitAddress() },
    })
    const hexesOf = (palette: PaletteController): string[] => palette.colors().map((color) => color.toHex())
    const paletteHex = (): string[] => hexesOf(planet.palette)
    let idleAfter = performance.now() + 1200
    const deferWarmup = (): void => { idleAfter = performance.now() + 900 }
    for (const event of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input', 'change', 'visibilitychange']) {
        document.addEventListener(event, deferWarmup, { capture: true, passive: true })
    }
    const warmOne = (mesh: Mesh, depth: boolean, layer?: Material): boolean => {
        const build = liveView.warm(renderer, mesh, depth, layer)
        if (!build) return false
        warming = build
        void build.then(() => {
            if (warming === build) {
                warming = null
                deferWarmup()
            }
        })
        return true
    }
    const warmWhenIdle = (now: number): void => {
        if (now < idleAfter || warming || drawing || recovering || document.hidden || liveView.failed()
            || planet.ring?.shadowPending() || gestures.held() || gestures.coasting() || gestures.pinching() || !stageZoom.resting()) return
        deferWarmup()
        // WebGL compilation can block the main thread even with compileAsync.
        if (backendOf(renderer) !== 'webgpu' || tabs.current === 'export') return
        const active = document.querySelector<HTMLElement>('#planet-type-list:popover-open .is-active')
        if (active) {
            const name = typeSelect.options[Number(active.dataset['index'])]?.value
            const type = (Object.keys(PLANETS) as PlanetTypeId[]).find((id) => PLANETS[id].name === name)
            if (!type || name === planet.metadata.name) return
            const coming = loadType(type)
            if (coming) return void coming.catch(() => {})
            const body: PlanetValues = PLANETS[type]
            const toSeed = seedFor(type)
            if (comesInGroup(type, toSeed, rollPreset(type))) return
            const { change } = rollDestination(type, toSeed)
            const lockedAtmo = lockedAtmosphereFor(type, toSeed)
            const cover = terrainLock.locked() ? knobs.cover ?? planet.cover() : null
            const candidate = cache.preview(body, toSeed, { ...knobs, cover, ...change, ...lockedAtmo })
            if (!candidate) return
            const depth = !!(body.depthBuffer || (body.ringHost && change.rings?.length))
            candidate.group.traverseVisible((mesh) => {
                if (!warming && mesh instanceof Mesh) warmOne(mesh, depth)
            })
            return
        }
        if (tabs.current !== 'orbit' || !planet.ring) return
        if ((knobs.rings?.filter((ring) => ring.on).length ?? 0) > 1) {
            planet.ring.warmPeers().some(({ mesh, material }) => warmOne(mesh, true, material))
            return
        }
        const { style: first } = newRing(0)
        const styles: readonly SheetStyle[] = knobs.rings?.length ? ['braid', 'ice', 'bands', 'dust', 'classic'] : first === 'disk' || isRocky(first) ? [] : [first]
        for (const style of styles) {
            const mesh = planet.ring.warmMesh(style)
            if (mesh && warmOne(mesh, true)) break
        }
    }
    const layersOf = (type: PlanetTypeId): PlanetValues['layers'] => PLANETS[type].layers
    const surfaceCount = (type: PlanetTypeId): number =>
        layersOf(type).reduce((sum, { colors, darkColors }) => sum + colors.length + (darkColors?.length ?? 0), 0)
    const activePalette = (): Color[] => {
        const type = typeUp()
        return atmosphereActive(type, knobs) ? paletteUp().colors() : paletteUp().colors().slice(0, surfaceCount(type))
    }
    const surfaceHex = (): string[] => planet.palette.colors().slice(0, surfaceCount(planetId(planet))).map((color) => color.toHex())
    const rimHex = (): string[] => planet.palette.colors().slice(surfaceCount(planetId(planet))).map((color) => color.toHex())
    const atmosphereKnob = (type: PlanetTypeId, on: boolean): boolean | undefined =>
        canHaveAtmosphere(type) && on !== defaultAtmosphere(type) ? on : undefined
    let atmoBasis: { type: PlanetTypeId, surface: readonly string[], rim: readonly string[] } = { type: 'islands', surface: [], rim: [] }
    const syncAtmoBasis = (): void => {
        const type = planetId(planet)
        const surface = surfaceHex()
        atmoBasis = { type, surface, rim: canHaveAtmosphere(type) ? atmosphereColorsFor(type, surface) : [] }
    }
    const resetAtmoBasis = (): void => {
        atmoBasis = { type: planetId(planet), surface: surfaceHex(), rim: rimHex() }
    }
    const rimFollows = (type: PlanetTypeId): boolean => {
        if (!canHaveAtmosphere(type)) return false
        const count = surfaceCount(type)
        const all = planet.palette.colors()
        const current = all.slice(count).map((color) => color.toHex())
        const expected = atmoBasis.type === type && atmoBasis.surface.length === count
            ? atmoBasis.rim
            : atmosphereColorsFor(type, all.slice(0, count).map((color) => color.toHex()))
        return current.join() === expected.join()
    }
    const followAtmosphere = (): boolean => {
        const type = planetId(planet)
        if (!canHaveAtmosphere(type) || colorsLocked(type)) return false
        const count = surfaceCount(type)
        const all = planet.palette.colors()
        const surface = all.slice(0, count).map((color) => color.toHex())
        if (atmoBasis.type === type && atmoBasis.surface.join() === surface.join()) return false
        const current = all.slice(count).map((color) => color.toHex())
        const derived = atmosphereColorsFor(type, surface)
        const follows = atmoBasis.type === type && atmoBasis.surface.length === count && current.join() === atmoBasis.rim.join()
        const changed = follows && current.join() !== derived.join()
        if (changed) {
            planet.palette.setColors([...all.slice(0, count), ...derived.map((hex) => Color.fromHex(hex))])
            layerList.showColors()
        }
        atmoBasis = { type, surface, rim: derived }
        return changed
    }
    let ringBasis = { seed, palette: [] as string[] }
    let seededRingMatches = new WeakSet<RingSpec>()
    const followRing = (): boolean => {
        if (knobs.group) return false
        const palette = paletteHex()
        const colors = seededRingColors(seed, palette)
        const previous = seededRingColors(ringBasis.seed, ringBasis.palette).join()
        const worn = knobs.rings ?? []
        const rings = worn.map((ring, index) => {
            const key = ring.colors.join()
            if (ringCard.locked(index)) {
                if (key === previous) seededRingMatches.add(ring)
                return ring
            }
            if (key === colors.join() || (key !== previous && !seededRingMatches.has(ring))) return ring
            const followed = { ...ring, colors }
            if (handPlaced.has(ring)) handPlaced.add(followed)
            return followed
        })
        ringBasis = { seed, palette }
        if (rings.every((ring, index) => ring === worn[index])) return false
        setKnobs({ rings })
        ringCard.sync()
        return true
    }

    const syncDither = (): void => {
        planet.setDither(ditherInput.value as DitherMode)
    }

    const syncLook = (): void => {
        planet.setLook(look)
        for (const key of ['drama', 'tintStrength', 'highlight'] as const) {
            const input = lookInputs[key]
            moveSlider(input, look[key])
            showReadout(input, look[key].toFixed(2))
        }
        syncLookAvailability()
    }

    const syncLookAvailability = (): void => {
        const lit = effectiveLights(lights).length
        const selfLit = planet.lights === undefined
        const idle = { drama: lit < 2, highlight: lit === 0, tintStrength: lit === 0 }
        for (const key of ['drama', 'tintStrength', 'highlight'] as const) {
            const input = lookInputs[key]
            input.disabled = selfLit || idle[key]
            setDescribed(input, 'light-hint', selfLit)
            const hint = document.getElementById(`${key}-hint`)
            if (!hint) continue
            hint.hidden = selfLit || !idle[key]
            setDescribed(input, hint.id, !hint.hidden)
        }
    }

    const syncLights = (): void => {
        lightCards.sync(!planet.lights)
        syncLookAvailability()
    }

    const setLights = (next: readonly EditorLight[]): void => {
        lights = next
        planet.lights?.set(lights)
        syncLights()
        scheduleAddress()
    }

    const clearance = (spot: readonly [number, number]): number =>
        Math.min(...lights.map(({ position }) => Math.hypot(position[0] - spot[0], position[1] - spot[1])))
    $('light-add').addEventListener('click', () => {
        if (lights.length >= MAX_LIGHTS) return
        const color = NEW_LIGHT_COLORS.find((candidate) => !lights.some((light) => light.color === candidate)) ?? NEW_LIGHT_COLORS[0]
        const position = lights.length === 0 ? standingLights?.[0]?.position ?? NEW_LIGHT_POSITIONS[0]!
            : NEW_LIGHT_POSITIONS.find((spot) => clearance(spot) > NEW_LIGHT_CLEARANCE)
                ?? NEW_LIGHT_POSITIONS.reduce((best, spot) => clearance(spot) > clearance(best) ? spot : best)
        setLights([...lights, editorLight({ ...defaultLight(position), color })])
        commitAddress()
        announce(`Light ${lights.length} added`)
        if ($<HTMLButtonElement>('light-add').disabled) $('light-rows').lastElementChild?.querySelector<HTMLElement>('[data-part="toggle"]')?.focus()
    })

    const scaleFromSlider = (): number => {
        const [minimum, maximum] = KNOB_LIMITS.scale
        return Math.min(maximum, Math.max(minimum, hundredths(2 ** (Number(scaleInput.value) / 100))))
    }

    const coverShown = (): number | null => {
        const body = starUp()
        return body ? surfaceOf().cover ?? hundredths(standingOf(body.type, body.seed, choiceFor(body.type)).cover) : planet.cover()
    }
    const syncKnobReadouts = (): void => {
        const { ringRoll, ringPitch } = knobs
        const { scale, detail, cover: held } = surfaceOf()
        showReadout(scaleInput, `${scale.toFixed(2)}×`)
        showReadout(detailInput, signed(detail))
        showReadout(ringRollInput, `${ringRoll}°`)
        showReadout(ringPitchInput, `${ringPitch}°`)
        const cover = coverShown()
        const pinned = held !== null && cover !== null
        showReadout(coverInput, cover === null ? '–' : planet.star ? amount(cover) : cover.toFixed(2))
        coverState.hidden = cover === null
        coverState.textContent = pinned ? 'Pinned' : 'Seeded'
        coverState.classList.toggle('ui-pill--spark', pinned)
        coverState.classList.toggle('ui-pill--ok', !pinned)
        coverReset.disabled = !pinned || terrainLock.locked()
        coverInput.parentElement?.toggleAttribute('data-seeded', !pinned)
        refreshSlider(coverInput)
        const ash = effectiveAsh()
        for (const [key, input] of ashInputs) {
            showReadout(input, key === 'count' ? String(ash[key]) : ash[key].toFixed(2))
        }
        const { caps, size, thickness, haze } = floraOf(seed, knobs)
        showReadout(capsInput, amount(caps))
        showReadout(capSizeInput, amount(size))
        showReadout(hazeInput, amount(haze))
        showReadout(thicknessInput, `${thickness.toFixed(2)}×`)
    }

    const syncPose = (): void => {
        const solid = planet.solid !== undefined
        for (const field of document.querySelectorAll<HTMLElement>('#sec-pose [data-pose]')) field.hidden = (field.dataset['pose'] === 'rock') !== solid
        const [low, high] = tipLimits(planetId(planet))
        tipInput.min = String(low)
        tipInput.max = String(high)
        const id = starUp()?.id ?? null
        const bound = id !== null && (planet.star?.stars?.pose(id).yields ?? 0) === 1
        $('tip-hint').textContent = bound ? 'Its partner holds it in line with the orbit' : 'This type has no tip'
        setAvailable(tipInput, $('tip-hint'), low !== high && !bound)
        tiltInput.disabled = bound
        setDescribed(tiltInput, 'tip-hint', bound)
        const pose = poseOf(id)
        const shown = solid
            ? [[poseInputs.roll, pose.tilt], [poseInputs.pitch, pose.tip], [poseInputs.yaw, pose.pivot]] as const
            : [[tiltInput, pose.tilt], [tipInput, pose.tip], [pivotInput, pose.pivot]] as const
        for (const [input, value] of shown) {
            moveSlider(input, value)
            showReadout(input, `${Math.round(value)}°`)
        }
        poseLock.apply()
    }

    const moveKnobs = (): void => {
        const cover = coverShown()
        const { scale, detail } = surfaceOf()
        moveSlider(scaleInput, 100 * Math.log2(scale))
        moveSlider(detailInput, detail)
        if (cover !== null) moveSlider(coverInput, cover)
    }
    const syncAsh = (): void => {
        const type = planetId(planet)
        const [fungal, ash] = [type === 'fungal', effectiveAsh()]
        const has = canPuff(type, seed, knobs)
        ashInput.checked = has && ash.on
        setAvailable(ashInput, $('ash-hint'), has)
        $('ash-hint').textContent = fungal ? 'Needs some Caps to puff' : 'Only Lava World has vents'
        $('ash-tip').dataset['tip'] = fungal ? 'spores' : has ? 'ash' : 'ashUnavailable'
        for (const part of document.querySelectorAll<HTMLElement>('[data-spores]')) part.hidden = (part.dataset['spores'] === 'yes') !== fungal
        $('ash-sliders').hidden = !ashInput.checked
        for (const [key, input] of ashInputs) {
            $(`ash-${key}-tip`).dataset['tip'] = `${fungal ? 'spores' : 'ash'}-${key}`
            input.parentElement!.dataset['planet'] = fungal ? 'spores' : 'lava'
            moveSlider(input, ash[key])
        }
    }
    let holeCards: ReturnType<typeof import('./editor/holeControls').createHoleCards> | null = null
    const holeLocked = (card: HoleCard | 'motion'): boolean => card === 'motion' ? motionLock.locked() : holeCards?.locked(card) ?? false
    // A hole's bright side shows which way it turns
    const faceSpin = (): void => {
        if (speed === 0 || planet.metadata !== PLANETS.blackHole) return
        const hole = holeCode().holeOf(seed, knobs)
        if (hole.back !== speed > 0) setKnobs({ hole: holeCode().holeKnob(seed, { ...hole, back: speed > 0 }) })
    }
    const syncHole = (): void => {
        const shown = planet.metadata === PLANETS.blackHole
        $('sec-terrain').hidden = shown
        if (!shown) return holeCards?.sync(false)
        faceSpin()
        holeCards ??= cardCode.blackHole!.createHoleCards({
            seed: () => seed, knobs: () => knobs, palette: () => planet.palette,
            set: (hole, settled, colors) => {
                refitting(() => { setKnobs({ hole: holeCode().holeKnob(seed, hole) }, settled) })
                if (colors) planet.palette.setColors(colors.map((hex) => Color.fromHex(hex)))
                if (colors || settled) layerList.showColors()
                // Rings count in horizon radii, from the disk's edge
                if (settled) ringCard.sync()
                onEdit(settled)
            },
            apply: ({ seed: lookSeed, hole: picked, colors, pose: { tip, tilt: lean, pivot } }) => {
                const hole = holeCode().keepHole(picked, holeCode().holeOf(seed, knobs), holeLocked)
                applyLook(lookSeed, { hole }, colors, lean, { tip, pivot })
                if (!motionLock.locked() && !stillMotion.matches) moveSpeed(hole.back ? 0.1 : -0.1)
                refitScene()
                layerList.rebuild()
                syncKnobs()
                syncBody()
                onEdit(true)
            },
            reset: () => { rollSeed(seed, undefined, undefined, () => { onEdit(true) }) },
            onLock: () => { syncPaletteLock() },
        })
        holeCards.sync(true)
    }
    // A drag skips this so its thumb never snaps under the pointer.
    const syncKnobs = (): void => {
        const { layers } = planet.metadata
        const type = planetId(planet)
        const solid = planet.solid !== undefined
        const hasAtmo = canHaveAtmosphere(type)
        atmosphereInput.checked = atmosphereActive(type, knobs)
        setAvailable(atmosphereInput, $('atmosphere-hint'), hasAtmo)
        atmosphereTip.dataset['tip'] = hasAtmo ? 'atmosphere' : 'atmosphereUnavailable'
        syncAsh()
        const flora = floraOf(seed, knobs)
        for (const id of ['haze', 'caps', 'cap-size', 'cap-kinds', 'growth', 'ground', 'thickness']) $(`${id}-field`).hidden = type !== 'fungal'
        moveSlider(hazeInput, 100 * flora.haze)
        setAvailable(hazeInput, $('haze-hint'), atmosphereInput.checked)
        moveSlider(capsInput, 100 * flora.caps)
        moveSlider(capSizeInput, 100 * flora.size)
        kindInputs.forEach((input, i) => { input.value = flora.kinds[i] ?? '' })
        groundInput.value = flora.ground
        moveSlider(thicknessInput, 100 * Math.log2(flora.thickness))
        pressSegment(growthInput, flora.growth)
        moveKnobs()
        moveSlider(ringRollInput, knobs.ringRoll)
        moveSlider(ringPitchInput, knobs.ringPitch)
        setAvailable(scaleInput, $('scale-hint'), solid || layers.some(({ size }) => size !== undefined))
        setAvailable(detailInput, $('detail-hint'), solid || layers.some(({ octaves }) => octaves !== undefined))
        setAvailable(coverInput, $('cover-hint'), coverShown() !== null)
        pulsarControls.sync(planet.metadata === PLANETS.pulsar)
        syncHole()
        gasControls.sync(planet.metadata === PLANETS.gasGiant1)
        const edited = typeUp()
        coverTip.dataset['tip'] = `cover-${edited}`
        syncCompanions()
        starShell.sync(isStarType(edited) ? { type: edited, cards: cardsOf(edited) } : null)
        $('sec-ring').hidden = !planet.hasRing
        ringCard.sync()
        syncPaletteLock()
        for (const lock of [terrainLock, motionLock]) lock.apply()
        syncPose()
        showRotation()
        syncKnobReadouts()
    }

    // When a star's place moves, the old shared phase shows another surface
    const keepShared = (alter: () => void): void => {
        const place = planet.star?.place()
        alter()
        if (planet.star?.place() !== place) sharedPhase = linkPhase()
    }
    const applyKnobs = (settled: boolean): void => {
        keepShared(() => { planet.setKnobs(turning && turned === null ? { ...knobs, tip: turning.tip, pivot: turning.pivot } : knobs, settled) })
    }
    const setKnobs = (change: Partial<PlanetKnobs>, settled = true, refresh = stageZoom.syncMetrics): void => {
        knobs = { ...knobs, ...change }
        if (turning && gestures.held() !== 'spin' && !gestures.coasting()) {
            turning = null
            planet.star?.stars?.turn(null)
            syncTilt()
        }
        applyKnobs(settled)
        syncKnobReadouts()
        refresh()
    }

    /* The planet's Tilt goes through moveTilt */
    const setShown = (change: Partial<Posed & Pick<PlanetKnobs, 'scale' | 'detail' | 'cover'>>, settled = true): void => {
        const id = starUp()?.id
        setKnobs(id ? { group: systemCode().withHand(knobs.group!, id, change) } : change, settled)
    }
    const keepPaint = (): void => {
        const body = starUp()
        if (!body || body === knobs.group!.bodies[0]) return
        const palette = paletteUp()
        const colors = hexesOf(palette).join() === palette.defaults().map((color) => color.toHex()).join() ? undefined : hexesOf(palette)
        if (colors?.join() !== body.colors?.join()) setKnobs({ group: systemCode().withStar(knobs.group!, body.id, { colors }) })
    }

    // The caller has applied Pixels and Tilt to the planet.
    const syncPlanetControls = (): void => {
        syncDither()
        syncLook()
        syncLights()
        syncKnobs()
        layerList.rebuild()
        syncBody()
        background.resize(stage.clientWidth, stage.clientHeight, planet.pixels.value)
    }

    const moveTilt = (next: number): void => {
        tilt = next
        syncTilt()
        syncPose()
        stageZoom.syncMetrics()
    }
    const heldColors: Partial<Record<PlanetTypeId, Color[]>> = {}
    const paletteLocked = new Set<PlanetTypeId>()
    const colorsLocked = (type: PlanetTypeId): boolean =>
        (type === 'gasGiant1' && gasControls.locked('gas')) || (type === 'pulsar' && pulsarControls.locked()) || (type === 'blackHole' && holeLocked('hole'))
        || (isStarType(type) && (knobs.group ? locksFor(knobs.group.bodies[0]!.id) : locksOf(type))('star')) || paletteLocked.has(type)
    const paintLocked = (): boolean => { const id = starUp()?.id; return id ? locksFor(id)('star') : colorsLocked(planetId(planet)) }
    const tipFor = (type: PlanetTypeId, tip: number): number => {
        const [low, high] = tipLimits(type)
        if (type === 'asteroid') return ((tip % 360) + 360) % 360
        const signed = tip > 180 ? tip - 360 : tip
        return Math.min(high, Math.max(low, signed))
    }

    const wearsSeededRings = (from = seed, palette = paletteHex()): boolean => {
        const worn = knobs.rings ?? []
        const type = planetId(planet)
        if (knobs.group) return !worn.some((ring) => handPlaced.has(ring)) && systemCode().wearsSeeds(knobs.group, worn)
        return !worn.length || (!worn.some((ring) => handPlaced.has(ring)) && seedsRingSets(type, from, palette, choiceFor(type)).some((standing) =>
            worn.length === standing.length && worn.every((ring, index) => sameRing(ring, standing[index]!, { tip: knobs.tip }))))
    }

    const starSeeds = { star: seed, deadStar: seed }
    const locksOf = (type: StarTypeId): StarLocks => (card) => card === 'surface' ? terrainLock.locked() : card === 'motion' ? motionLock.locked()
        : card === 'pose' ? poseLock.locked() : starCards[type]?.locked(card) ?? false
    // By ID, for stars that aren't selected
    const asideLocks = new Map<string, ReadonlySet<StarCard>>()
    const asideOf = (id: string): StarLocks => (card) => asideLocks.get(id)?.has(card) ?? false
    const locksFor = (id: string): StarLocks => {
        const body = starUp()
        return id === body?.id ? locksOf(body.type) : asideOf(id)
    }
    const heldBy = (locks: StarLocks): ReadonlySet<StarCard> => new Set(STAR_CARDS.filter(locks))
    const showLocks = (locked: StarLocks): void => {
        const type = typeUp()
        if (isStarType(type)) cardsOf(type).setLocks(locked)
        for (const [card, lock] of [['surface', terrainLock], ['motion', motionLock], ['pose', poseLock]] as const) lock.set(locked(card))
    }
    let selectTicket = 0
    const selectStar = (id: string): void => {
        const ticket = ++selectTicket
        const body = knobs.group?.bodies.find((each) => each.id === id)
        if (!body) return
        const coming = loadType(body.type)
        if (coming) {
            coming.then(() => { if (ticket === selectTicket) selectStar(id) }, () => { if (ticket === selectTicket) showLinkNote(STAR_OFFLINE) })
            return
        }
        if (id !== selected) {
            picker.close()
            moveSelection(id)
            layerList.rebuild()
            syncKnobs()
        }
        companions?.mark.show()
        markStar()
    }
    const moveSelection = (id: string): void => {
        const left = knobs.group?.bodies.find((body) => body.id === selected)
        if (left) asideLocks.set(left.id, heldBy(locksOf(left.type)))
        selected = id
        showLocks(asideOf(id))
    }
    /* Call it once other stars are up */
    const settleSelection = (): void => {
        selectTicket += 1
        const body = starUp()
        if (!body) selected = 'a'
        else if (body.id !== selected || !cardCode[body.type]) moveSelection(knobs.group!.bodies[0]!.id)
    }
    /* `wanted` is a preset's id, null for None, or undefined for a reroll, which keeps a hand-picked Kind and True Color */
    const rollStar = (type: PlanetTypeId, toSeed: number, previousSeed: number, wanted?: string | null): AnyChoice | undefined => {
        if (!isStarType(type)) return undefined
        const { seeded, keepLocks } = modelOf(type)
        const choice = keptBy(type, knobs, knobs.group?.bodies[0] ?? null)
        const up = planetId(planet) === type
        const { kind, trueColor } = up && wanted === undefined ? choice : seeded
        // A Kind that the story picked goes with it
        const picked = up && wanted === undefined && knobs.group ? systemCode().freshChoice(knobs.group, knobs.group.bodies[0]!.id).kind : kind
        return keepLocks({ seed: up ? previousSeed : starSeeds[type], choice }, toSeed, { ...seeded, preset: wanted ?? null, kind: picked, trueColor } as AnyChoice, locksOf(type))
    }

    const keptGroup = (type: PlanetTypeId, toSeed: number, wanted?: string | null): Opening | null =>
        wanted === undefined && knobs.group && type === planetId(planet) ? companions?.reroll(toSeed) ?? null : null
    /* A lock holds what one star shows, so it keeps the next one alone */
    const comesInGroup = (type: PlanetTypeId, toSeed: number, wanted?: string | null): boolean => isStarType(type) && !STAR_CARDS.some((card) => card !== 'pose' && locksOf(type)(card))
        && rollsGroup(type, toSeed, rollStar(type, toSeed, seed, wanted)!)
    const groupFor = (type: PlanetTypeId, toSeed: number, wanted?: string | null, real?: RealId): Opening | null => !isStarType(type) ? null
        : real ? systemCode().openingOf(type, toSeed, real, 'pair') : keptGroup(type, toSeed, wanted) ?? (comesInGroup(type, toSeed, wanted) ? openingFor(type, toSeed, modelOf(type).seeded) : null)
    /* null when nothing is left to load; call it again once it resolves */
    const loadGroupFor = (type: PlanetTypeId, toSeed: number, wanted?: string | null, real?: RealId): Promise<unknown> | null => !isStarType(type) || !(real || keptGroup(type, toSeed, wanted) || comesInGroup(type, toSeed, wanted)) ? null
        : loadGroups(type) ?? loadType(type, [], groupFor(type, toSeed, wanted, real)!.system)

    /* For a star that is alone, which wears one Disk */
    const unplaced = (rings: readonly RingSpec[]): readonly RingSpec[] => !rings.some(({ circles }) => circles) ? rings
        : rings.map(({ circles: _circles, shift: _shift, ...ring }): RingSpec => ring).filter((ring, index, all) => !isDisk(ring) || all.findIndex(isDisk) === index)
    /* Last first, so that each lock stays with its ring */
    const dropped = (from: readonly RingSpec[], to: readonly RingSpec[]): readonly number[] => {
        let next = 0
        return from.flatMap((ring, index) => {
            const now = to[next]
            if (!now || now.seed !== ring.seed || isDisk(now) !== isDisk(ring)) return [index]
            next += 1
            return []
        }).reverse()
    }
    const isStarsRing = (ring: RingSpec, from: number, palette: readonly string[]): boolean => planet.star !== undefined && !handPlaced.has(ring)
        && (knobs.group ? systemCode().seedsRings(knobs.group).some((standing) => sameRing(ring, standing)) : isSeedsRing(ring, planetId(planet), from, palette, choiceFor(planetId(planet)), knobs.tip))
    const rollKnobs = (type: PlanetTypeId, palette: readonly string[], rings: 'keep' | 'seeded' = 'keep', previousSeed = seed, previousPalette = paletteHex(), toSeed = seed, star = rollStar(type, toSeed, previousSeed), preset = false, opening: Opening | null = null): { change: Partial<PlanetKnobs>, left: readonly number[], tilt: number | null, speed: number | null } => {
        const change: { -readonly [K in keyof PlanetKnobs]?: PlanetKnobs[K] } = {}
        if (type === 'gasGiant1') change.gas = keepLocked(seededGiant(toSeed).gas, knobs.gas, gasControls.locked)
        if (type === 'pulsar' && (!pulsarControls.locked() || !knobs.pulsar)) change.pulsar = seededPulsar(toSeed)
        if (type === 'blackHole') {
            const { holeKnob, holeOf, keepHole, seededHole } = holeCode()
            change.hole = holeKnob(toSeed, keepHole(seededHole(toSeed).hole, holeOf(previousSeed, knobs), holeLocked))
        }
        if (isStarType(type)) Object.assign(change, { [CHOICE_KEYS[type]]: undefined }, opening ? null : choiceKnob(type, star))
        change.group = opening?.system
        const worn = knobs.rings ?? []
        const standing = opening ? systemCode().standingRings(opening.system) : seededRings(type, toSeed, palette, star)
        // Indices of leaving rings that no newcomer replaces, last first
        let left: readonly number[] = []
        const reroll = (ring: RingSpec, index: number): RingSpec | null => {
            if (ringCard.locked(index)) return ring
            if ((preset && isDisk(ring)) || isStarsRing(ring, previousSeed, previousPalette)) return null
            const { on, shadow, equatorial, roll, pitch, circles } = ring
            // settleRings sends a ring whose star is gone to the first one
            const body = opening?.system.bodies.find(({ id }) => id === circles)
            const from = body ? { type: body.type, seed: body.seed, palette: restingColors(body), star: body.choice } : { type, seed: toSeed, palette, star }
            const rolled = { ...(isDisk(ring) ? { ...standingDisk(from.type, from.seed, from.palette, from.star), on, shadow, ...(!equatorial && { equatorial, roll, pitch }) } : {
                ...seededRing(from.seed, index, from.palette, from.type, ring),
                // Rerolled places could overlap the set's other rings.
                ...(worn.length > 1 && { distance: ring.distance, width: ring.width }),
            }), ...(circles && { circles }) }
            handPlaced.add(rolled)
            return rolled
        }
        const rerolled = (): readonly RingSpec[] => {
            const rolled = worn.map(reroll)
            const kept = rolled.filter((ring) => ring !== null)
            // Mirrors `coming` in followStarRings, in tsl/ring/seeded.ts
            const coming = !isStarType(type) ? [] : standing.filter((ring) => isDisk(ring) ? !kept.some(isDisk) : !kept.length || rolled[0] === null)
            left = rolled.flatMap((ring, index) => ring === null ? [index] : []).slice(coming.length).reverse()
            const room = rolled.includes(null) ? rolled.indexOf(null) : kept.length
            return [...kept.slice(0, room), ...coming, ...kept.slice(room)].slice(0, MAX_RINGS)
        }
        const next = !worn.some((_, index) => ringCard.locked(index)) && (rings === 'seeded' || wearsSeededRings(previousSeed, previousPalette)) ? standing
            : rings === 'seeded' ? worn : rerolled()
        const settled = keepHands(next, opening ? systemCode().settleRings(opening.system, next) : type === 'blackHole' ? unplaced(next).filter((ring) => !isDisk(ring)) : unplaced(next))
        change.rings = settled.length ? settled : undefined
        left = [...left, ...dropped(next, settled)]
        const rolled = { ...seededBody(type, toSeed, ridesEquator(type, next), star), ...(opening && { tilt: wrapDegrees(opening.pose.tilt), tip: opening.pose.tip, pivot: wrapDegrees(-opening.pose.pivot) }) }
        let rolledTilt: number | null = null
        // In a group, the Pose card is one star's, and the orbit has another
        if (knobs.group ? opening !== null && companions?.locks.pose.locked() : poseLock.locked()) change.tip = tipFor(type, knobs.tip)
        else {
            rolledTilt = rolled.tilt
            change.tip = rolled.tip
            change.pivot = rolled.pivot
        }
        if (!terrainLock.locked()) {
            change.scale = rolled.scale
            change.detail = rolled.detail
            if (isStarType(type)) change.cover = null
            if (!atmosphereHeld) change.atmosphere = atmosphereKnob(type, rolled.atmosphere)
            change.flora = undefined
        }
        change.ash = ashName(type) ? ashOverrides(lockedAsh[type] ?? heldAsh, rolled.ash) : undefined
        return { change, left, tilt: rolledTilt, speed: motionLock.locked() || stillMotion.matches || isStarType(type) ? null : rolled.speed }
    }

    const lockedAtmosphereFor = (type: PlanetTypeId, toSeed: number): Partial<PlanetKnobs> => {
        if (!terrainLock.locked()) return {}
        if (!canHaveAtmosphere(type)) return { atmosphere: undefined }
        const lockedOn = lockedAtmosphere ?? seededBody(type, toSeed).atmosphere
        return { atmosphere: atmosphereKnob(type, lockedOn) }
    }

    const seedFor = (type: PlanetTypeId): number => seed === openingSeed(planetId(planet)) ? openingSeed(type) : seed
    const rollPreset = (type: PlanetTypeId): string | undefined => seed === openingSeed(planetId(planet)) ? OPENING_PRESETS[type] : undefined
    const rollDestination = (type: PlanetTypeId, toSeed: number) => {
        const held = colorsLocked(type) ? heldColors[type] : undefined
        const opening = groupFor(type, toSeed, rollPreset(type))
        const star = opening?.system.bodies[0]!.choice ?? rollStar(type, toSeed, seed, rollPreset(type))
        const palette = held?.map((color) => color.toHex()) ?? defaultColors(type, toSeed, star).map((color) => `#${color.toString(16).padStart(6, '0')}`)
        return { ...rollKnobs(type, palette, 'keep', seed, paletteHex(), toSeed, star, false, opening), held }
    }

    let putAway: Partial<Record<StarTypeId, Staged & { readonly ringLocks: readonly boolean[] }>> = {}
    typeSelect.addEventListener('change', () => {
        const outgoing = planet
        const leaving = planetId(outgoing)
        const type = (Object.keys(PLANETS) as PlanetTypeId[]).find((id) => PLANETS[id].name === typeSelect.value)!
        dropRoll()
        // Picked again while another type's code loads
        if (type === leaving) return
        if (knobs.group) {
            const { bodies } = knobs.group
            putAway[leaving as StarTypeId] = {
                system: castNow(), first: bodies[0]!, colors: paletteHex(), rings: knobs.rings ?? [], pose: poseOf(null),
                selected, locks: new Map(bodies.map(({ id }) => [id, heldBy(locksFor(id))])), ringLocks: ringCard.locks(),
            }
        }
        const back = isStarType(type) ? putAway[type] : undefined
        if (back?.first.seed === seedFor(type)) return afterStars(typesIn(back.system!), back.system, () => {
            if (colorsLocked(leaving)) heldColors[leaving] = outgoing.palette.colors()
            restage(back)
            ringCard.setLocks(back.ringLocks)
        })
        const coming = loadType(type) ?? loadGroupFor(type, seedFor(type), rollPreset(type))
        if (coming) {
            endLookup()
            const wanted = (): boolean => typeSelect.value === PLANETS[type].name && planetId(planet) !== type
            coming.then(() => {
                if (wanted()) typeSelect.dispatchEvent(new Event('change'))
            }, () => {
                if (!wanted()) return
                typeSelect.value = planet.metadata.name
                showLinkNote(offlineNote(type))
            })
            return
        }
        if (colorsLocked(leaving)) heldColors[leaving] = outgoing.palette.colors()
        if (isStarType(leaving)) starSeeds[leaving] = seed
        atmosphereHeld = false
        heldAsh = {}
        const toSeed = seedFor(type)
        if (terrainLock.locked() && ashName(type)) lockedAsh[type] ??= seededAsh(type, toSeed)
        knobs = { ...knobs, ...surfaceOf(), cover: terrainLock.locked() ? coverShown() : null, ...(terrainLock.locked() && leaving === 'fungal' && { flora: floraOf(seed, knobs) }), ...(leaving === 'blackHole' && { hole: holeCode().holeOf(seed, knobs) }) }
        paletteLock.set(paletteLocked.has(type))
        const { change, left, tilt: rolledTilt, speed: rolledSpeed, held } = rollDestination(type, toSeed)
        const lockedAtmo = lockedAtmosphereFor(type, toSeed)
        if (terrainLock.locked() && canHaveAtmosphere(type)) {
            lockedAtmosphere ??= seededBody(type, toSeed).atmosphere
        }
        if (toSeed !== seed) moveSeed(toSeed)
        left.forEach(ringCard.removeAt)
        knobs = { ...knobs, ...change, ...lockedAtmo }
        settleSelection()
        cancelTurn()
        if (rolledTilt !== null) tilt = rolledTilt
        pendingStyle = undefined
        planet = cache.take(typeSelect.value, seed, knobs)
        companions?.land(null)
        if (held || planet.star) paint(planet, held)
        syncAtmoBasis()
        planet.pixels.value = Number(pixelsNumber.value)
        planet.rotation.value = tiltRadians(tilt)
        ringCard.clearCustom()
        if (rolledSpeed !== null) moveSpeed(rolledSpeed)
        const leavingLight = standingLights?.[0]?.position
        standingLights = planet.lights?.get() ?? null
        const spot = standingLights?.[0]?.position
        // Only a light nobody placed follows to the new type's standing spot.
        const standing = (light: EditorLight): boolean => !!leavingLight && light.position[0] === leavingLight[0] && light.position[1] === leavingLight[1]
        if (spot) lights = lights.map((light, index) => index === 0 && !light.locked && standing(light) ? { ...light, position: spot } : light)
        planet.lights?.set(lights)
        liveView.show(planet)
        sharedPhase = linkPhase()
        refitScene()
        syncPlanetControls()
        dropPlainScene()
        bringDisk()
    })
    const refitScene = (): void => {
        if (!loadedScene) return
        const { celestialType, export: { zoomPicked: _zoomPicked, ...settings } } = loadedScene
        const type = planetId(planet)
        const opened = openingFrames(celestialType)
        if (settings.frameCount === opened.frameCount && settings.columns === opened.columns) Object.assign(settings, openingFrames(type))
        loadedScene = { ...loadedScene, celestialType: type, canvas: autoCanvas(type, planet.pixels.value, knobs, seed), body: { ...loadedScene.body, center: [0.5, 0.5] }, export: settings }
    }

    const refitting = (edit: () => void): void => {
        const cells = (): number => bodyFrameCells(planet.metadata, planet.pixels.value, knobs, seed)
        const before = cells()
        edit()
        if (cells() !== before) refitScene()
    }

    const moveSeed = (next: number): void => {
        seed = next
        backgroundSeed = seed
        background.reseed(backgroundSeed)
        followLiveBackdrop(false)
        showSeed()
    }
    const reseed = (next: number): void => {
        picker.close()
        cancelTurn()
        keepShared(() => { planet.reseed(next) })
        moveSeed(next)
        layerList.showColors()
        syncKnobs()
    }
    const showSeed = (): void => {
        seedInput.value = String(seed)
        $('seed-pill').textContent = `#${seed}`
    }

    // What sizes the frame besides the type and Pixels
    const framing = (): string => JSON.stringify([
        knobs.rings ?? null,
        planet.metadata === PLANETS.pulsar ? knobs.pulsar : null,
        planet.metadata === PLANETS.blackHole ? holeCode().holeReach(holeCode().holeOf(seed, knobs)) : null,
        planet.star ? bodyFrameCells(planet.metadata, planet.pixels.value, knobs, seed) : null,
        overhangOf(planet.metadata, knobs, seed),
        atmosphereActive(planetId(planet), knobs),
    ])
    // A later roll, type, or link drops one that waits for a group's code
    let rollTicket = 0
    let rolling = false
    const dropRoll = (): void => {
        rollTicket += 1
        rolling = false
    }
    /* `done` can run late, because a group's code may load first */
    const rollSeed = (next: number, wanted?: string | null, real?: RealId, done = (): void => {}): void => {
        const type = planetId(planet)
        dropRoll()
        const coming = loadGroupFor(type, next, wanted, real)
        if ($('link-note-text').textContent === STAR_OFFLINE) showLinkNote(null)
        if (coming) return afterLoad([coming], () => {
            rollSeed(next, wanted, real, done)
            if (!rolling) onEdit(true)
        })
        const opening = groupFor(type, next, wanted, real)
        // Before the seed moves, so a lock holds what shows
        if (type === 'blackHole') knobs = { ...knobs, hole: holeCode().holeOf(seed, knobs) }
        // A group and a lone star can't share a runtime
        const swaps = (opening !== null) !== (knobs.group !== undefined)
        const framed = framing()
        const wasAtmo = atmosphereActive(type, knobs)
        const ashVisibility = planet.ashLayer()?.visible
        const held = colorsLocked(type) ? planet.palette.colors() : null
        const keepAtmo = !held && type === 'gasGiant1' && !rimFollows(type)
            ? planet.palette.colors().slice(surfaceCount(type))
            : null
        if (terrainLock.locked()) {
            const kept = { ...surfaceOf(), cover: coverShown(), ...(type === 'fungal' && { flora: floraOf(seed, knobs) }) }
            if (knobs.group) knobs = { ...knobs, ...kept }
            else setKnobs(kept)
        }
        ringCard.clearCustom()
        const previousSeed = seed
        const previousPalette = paletteHex()
        const star = opening?.system.bodies[0]!.choice ?? rollStar(type, next, previousSeed, wanted)
        if (swaps) {
            picker.close()
            cancelTurn()
            moveSeed(next)
        } else reseed(next)
        companions?.land(opening)
        if (held) planet.palette.setColors(held)
        else if (type === 'gasGiant1' || type === 'pulsar' || type === 'blackHole') {
            const defaults = planet.palette.defaults()
            planet.palette.setColors(keepAtmo ? [...defaults.slice(0, surfaceCount(type)), ...keepAtmo] : defaults)
        }
        if (!colorsLocked(type)) syncAtmoBasis()
        // A star's rings need the new class's colors before paint() applies them
        const palette = isStarType(type) && !held ? standingOf(type, seed, star).colors : paletteHex()
        const { change, left, tilt: rolledTilt, speed: rolledSpeed } = rollKnobs(type, palette, 'keep', previousSeed, previousPalette, seed, star, wanted !== undefined, opening)
        left.forEach(ringCard.removeAt)
        if (rolledTilt !== null && !swaps) moveTilt(rolledTilt)
        if (swaps) {
            tilt = rolledTilt ?? tilt
            knobs = { ...knobs, ...change }
            settleSelection()
            takePlanet(planet.metadata.name)
        } else {
            setKnobs(change)
            settleSelection()
        }
        if (planet.star) paint(planet, held ?? undefined)
        if (rolledSpeed !== null) moveSpeed(rolledSpeed)
        if (swaps || atmosphereActive(type, knobs) !== wasAtmo || planet.ashLayer()?.visible !== ashVisibility) layerList.rebuild()
        else layerList.showColors()
        if (framing() !== framed) refitScene()
        syncKnobs()
        syncBody()
        if (swaps) stageZoom.syncMetrics()
        done()
    }
    $('seed-reroll').addEventListener('click', () => { rollSeed(Math.floor(Math.random() * 1_000_000)) })
    seedInput.addEventListener('change', () => {
        // Number('') is 0, but a cleared field isn't seed 0.
        const next = seedInput.value.trim() === '' ? NaN : Number(seedInput.value)
        if (Number.isSafeInteger(next) && next >= 0) rollSeed(next)
        else seedInput.value = String(seed)
    })

    const clampPixels = (value: number): number => Math.max(12, Math.min(2048, Math.round(value)))
    const syncPixels = (value: number): void => {
        const pixels = clampPixels(value)
        moveSlider(pixelsInput, pixels)
        pixelsNumber.value = String(pixels)
        pressSegment(pixelPresets, String(pixels))
        planet.pixels.value = pixels
        ringCard.sync()
        syncCompanions()
        syncBody()
        background.resize(stage.clientWidth, stage.clientHeight, pixels)
    }
    pixelsInput.addEventListener('input', () => { syncPixels(pixelsInput.valueAsNumber) })
    setupNumberField(pixelsNumber, syncPixels)
    setupSegments(pixelPresets, (value) => {
        syncPixels(Number(value))
        onEdit(true)
    })

    const speedInput = $<HTMLInputElement>('rotation-speed')
    /* ↺ is counterclockwise seen from the north pole, or from a disk's facing side. */
    const showRotation = (): void => {
        const turning = speed < 0 ? 'clockwise' : 'counterclockwise'
        const amount = Math.abs(speed).toFixed(2)
        $('rotation-speed-value').textContent = speed === 0 ? '0' : `${speed < 0 ? '↻' : '↺'} ${amount}`
        speedInput.setAttribute('aria-valuetext', speed === 0 ? '0, still' : `${amount}, ${turning}`)
    }
    const syncSpeed = (): void => {
        speed = Number(speedInput.value)
        faceSpin()
        showRotation()
        ringCard.sync()
    }
    const moveSpeed = (next: number): void => {
        moveSlider(speedInput, next)
        syncSpeed()
    }
    speedInput.addEventListener('input', () => {
        const fell = speed > 0
        syncSpeed()
        // A change of direction reverses how the pulse reads the phase; this holds it in place
        if (speed > 0 !== fell) planet.pulse?.(!fell, fell ? -2 * phase : 2 * phase)
        if (speed === 0) sharedPhase = linkPhase()
    })

    const syncTilt = (): void => {
        planet.rotation.value = tiltRadians(turned === null ? poseShown().tilt : tilt)
    }
    const tiltFrom = (input: HTMLInputElement): void => {
        if (knobs.group) {
            gestures.stopSpin()
            setShown({ tilt: Number(input.value) })
            return syncPose()
        }
        // A stopped coast needs settling, and a solid body drops the turn a drag left it holding.
        if (gestures.coasting() || planet.solid) {
            gestures.stopSpin()
            setKnobs({})
        }
        moveTilt(Number(input.value))
    }
    tiltInput.addEventListener('input', () => { tiltFrom(tiltInput) })

    ditherInput.addEventListener('change', () => {
        syncDither()
        syncLights()
        if (loadedScene) loadedScene = withDither(loadedScene, ditherInput.value as DitherMode)
        dropPlainScene()
    })
    for (const key of ['drama', 'tintStrength', 'highlight'] as const) {
        const input = lookInputs[key]
        input.addEventListener('input', () => {
            look = { ...look, [key]: hundredths(Number(input.value)) }
            syncLook()
        })
    }

    atmosphereInput.addEventListener('change', () => {
        const type = planetId(planet)
        if (!canHaveAtmosphere(type)) return
        atmosphereHeld = true
        const framed = framing()
        setKnobs({ atmosphere: atmosphereKnob(type, atmosphereInput.checked) })
        setAvailable(hazeInput, $('haze-hint'), atmosphereInput.checked)
        layerList.rebuild()
        if (framing() !== framed) refitScene()
        syncBody()
        onEdit(true)
    })

    /* For knobs that can move the body's outline */
    const setGrowth = (change: Partial<PlanetKnobs>): void => {
        const framed = framing()
        setKnobs(change)
        if (framing() === framed) return
        refitScene()
        syncBody()
    }
    const editAsh = (change: Partial<AshSettings>): void => {
        const type = planetId(planet)
        if (!ashName(type)) return
        heldAsh = { ...heldAsh, ...change }
        const locked = lockedAsh[type]
        if (locked) lockedAsh[type] = { ...locked, ...change }
        setGrowth({ ash: ashOverrides({ ...effectiveAsh(), ...change }, seededAsh(type, seed)) })
    }
    ashInput.addEventListener('change', () => {
        editAsh({ on: ashInput.checked, hidden: false })
        syncKnobs()
        layerList.rebuild()
        onEdit(true)
    })
    for (const [key, input] of ashInputs) {
        input.addEventListener('input', () => { editAsh({ [key]: input.valueAsNumber }) })
    }

    const editFlora = (change: Partial<Flora>): void => {
        const puffed = planet.ashLayer() !== null
        setGrowth({ flora: floraKnob(seed, { ...floraOf(seed, knobs), ...change }) })
        syncAsh()
        if ((planet.ashLayer() !== null) !== puffed) layerList.rebuild()
    }
    capsInput.addEventListener('input', () => { editFlora({ caps: hundredths(Number(capsInput.value) / 100) }) })
    capSizeInput.addEventListener('input', () => { editFlora({ size: hundredths(Number(capSizeInput.value) / 100) }) })
    hazeInput.addEventListener('input', () => { editFlora({ haze: hundredths(Number(hazeInput.value) / 100) }) })
    kindInputs.forEach((input, slot) => {
        input.addEventListener('change', () => {
            const old = floraOf(seed, knobs).kinds
            const picked = input.value as CapKind | ''
            const kinds = picked === '' ? old.filter((_, i) => i !== slot) : old.map((kind) => kind === picked ? old[slot] ?? kind : kind)
            if (picked !== '') kinds[slot] = picked
            editFlora({ kinds: [...new Set(kinds)].filter(Boolean) })
            syncKnobs()
            onEdit(true)
        })
    })
    groundInput.addEventListener('change', () => {
        editFlora({ ground: groundInput.value as GroundLook })
        onEdit(true)
    })
    thicknessInput.addEventListener('input', () => { editFlora({ thickness: hundredths(2 ** (Number(thicknessInput.value) / 100)) }) })
    setupSegments(growthInput, (growth) => {
        editFlora({ growth: growth as Growth })
        onEdit(true)
    })
    scaleInput.addEventListener('input', () => { setShown({ scale: scaleFromSlider() }, false) })
    detailInput.addEventListener('input', () => { setShown({ detail: Number(detailInput.value) }, false) })
    // The slider is finer than a hundredth, so a native single key press changes nothing.
    scaleInput.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key]
        if (!step) return
        event.preventDefault()
        const [minimum, maximum] = KNOB_LIMITS.scale
        setShown({ scale: Math.min(maximum, Math.max(minimum, hundredths(surfaceOf().scale + step / 100))) })
        syncKnobs()
        commitAddress()
    })
    for (const input of [scaleInput, detailInput]) {
        // A drag that ends where it began fires no change event, so pointerup settles it too.
        for (const type of ['change', 'pointerup']) input.addEventListener(type, () => { setKnobs({}) })
    }
    coverInput.addEventListener('input', () => { setShown({ cover: Number(coverInput.value) }) })
    ringRollInput.addEventListener('input', () => { setKnobs({ ringRoll: Number(ringRollInput.value) }) })
    ringPitchInput.addEventListener('input', () => { setKnobs({ ringPitch: Number(ringPitchInput.value) }) })
    poseInputs.roll.addEventListener('input', () => { tiltFrom(poseInputs.roll) })
    for (const [input, key] of [[poseInputs.pitch, 'tip'], [poseInputs.yaw, 'pivot'], [pivotInput, 'pivot']] as const) {
        input.addEventListener('input', () => {
            gestures.stopSpin()
            setShown({ [key]: Number(input.value) })
            syncPose()
        })
    }
    tipInput.addEventListener('input', () => {
        gestures.stopSpin()
        setShown({ tip: Number(tipInput.value) }, false)
        syncPose()
        ringCard.sync()
    })
    for (const type of ['change', 'pointerup']) tipInput.addEventListener(type, () => { setKnobs({}) })
    coverReset.addEventListener('click', () => {
        setShown({ cover: null })
        syncKnobs()
        coverInput.focus()
    })

    const syncAberration = (): void => {
        aberration = caToggle.checked
        document.body.classList.toggle('ca-off', !aberration)
        liveView.setAberration(aberration)
        background.setAberration(aberration)
    }
    caToggle.addEventListener('change', () => {
        syncAberration()
        if (loadedScene) loadedScene = { ...loadedScene, effects: withChromaticAberration(loadedScene.effects, caToggle.checked) }
        dropPlainScene()
    })

    const recolor = (change: () => void) => (): void => {
        picker.close()
        change()
        layerList.showColors()
        onEdit(true)
    }
    const applyLook = (lookSeed: number, change: Partial<PlanetKnobs>, colors: readonly string[], lean: number, pose: { readonly tip: number, readonly pivot?: number }): void => {
        reseed(lookSeed)
        setKnobs({ ...change, ...(!poseLock.locked() && pose) })
        if (!poseLock.locked()) moveTilt(lean)
        syncPose()
        recolor(() => { planet.palette.setColors(colors.map((hex) => Color.fromHex(hex))) })()
    }
    const pulsarControls = setupPulsarControls({
        knobs: () => knobs.pulsar ?? DEFAULT_PULSAR,
        setKnobs: (pulsar, settled) => {
            refitting(() => { setKnobs({ pulsar }, settled) })
            onEdit(settled)
        },
        palette: () => planet.palette,
        seed: () => seed,
        applyLook: ({ seed: lookSeed, knobs: pulsar, colors, tip, roll }) => { applyLook(lookSeed, { pulsar }, colors, roll, { tip }) },
        recolor: (colors) => { recolor(() => { planet.palette.setColors(colors) })() },
        onLock: () => { syncPaletteLock() },
    })
    const gasControls = setupGasControls({
        knobs: () => knobs,
        setGas: (gas, settled) => {
            setKnobs({ gas }, settled)
            ringCard.sync()
            onEdit(settled)
        },
        palette: () => planet.palette,
        seed: () => seed,
        tilt: () => tilt,
        tip: () => knobs.tip,
        cover: () => planet.cover(),
        lights: () => lights,
        standingLight: () => standingLights?.[0]?.position ?? [0, 0],
        applyPreset: (preset) => { applyGasPreset(preset) },
        seededDiffers: () => {
            const defaults = planet.palette.defaults().map((color) => color.toHex())
            const { change, tilt: rolledTilt, speed: rolledSpeed } = rollKnobs('gasGiant1', defaults, 'seeded')
            const moved = (Object.keys(change) as (keyof PlanetKnobs)[]).some((key) => JSON.stringify(change[key]) !== JSON.stringify(knobs[key]))
            return moved || (rolledTilt !== null && rolledTilt !== tilt) || (rolledSpeed !== null && rolledSpeed !== speed)
                || (!terrainLock.locked() && knobs.cover !== null) || paletteHex().join() !== defaults.join()
        },
        applySeeded: () => {
            picker.close()
            cancelTurn()
            const framed = framing()
            const { change, tilt: rolledTilt, speed: rolledSpeed } = rollKnobs('gasGiant1', planet.palette.defaults().map((color) => color.toHex()), 'seeded')
            if (rolledTilt !== null) moveTilt(rolledTilt)
            if (change.rings !== knobs.rings) ringCard.clearCustom()
            setKnobs({ ...change, ...(!terrainLock.locked() && { cover: null }) })
            if (rolledSpeed !== null) moveSpeed(rolledSpeed)
            planet.palette.setColors(planet.palette.defaults())
            resetAtmoBasis()
            settleGas(framed)
        },
        recolor: (colors) => {
            recolor(() => { planet.palette.setColors([...colors, ...planet.palette.colors().slice(colors.length)]) })()
        },
        onLock: () => {
            syncPaletteLock()
            if (!colorsLocked(planetId(planet)) && followAtmosphere()) commitAddress()
        },
    })
    let starFrame: string | null = null
    const setStar = (part: Partial<AnyChoice>, settled: boolean, repaint: Repaint = 'follow'): void => {
        const type = typeUp()
        if (!isStarType(type)) return
        const choice = keptBy(type)
        const locked = locksOf(type)
        const from = seedUp()
        const next = modelOf(type).keepLocks({ seed: from, choice }, from, { ...choice, ...part } as AnyChoice, locked)
        const { group } = knobs
        const past = group && selected !== group.bodies[0]!.id
        const kept = group ? { group: systemCode().recast(group, selected, { choice: next }) } : { [CHOICE_KEYS[type]]: undefined, ...choiceKnob(type, next) }
        const [before, after] = [standingOf(type, from, choiceFor(type)), standingOf(type, from, choiceFor(type, { ...knobs, ...kept }))]
        const held = hexesOf(paletteUp())
        starFrame ??= framing()
        const { tilt: turned, colors, ...shared } = followStar(before, after, { ...knobs, tilt, colors: held }, locked)
        const palette = repaint === 'reset' ? after.colors : repaint === 'keep' ? held : colors
        const worn = knobs.rings ?? []
        const rings = kept.group ? wearsSeededRings() ? systemCode().standingRings(kept.group) : worn : followStarRings(type, seed, { choice, palette: held }, { choice: next, palette }, worn, {
            tip: knobs.tip, touched: (ring) => handPlaced.has(ring), locked: (ring) => ringCard.locked(worn.indexOf(ring)),
        })
        if (rings.length === worn.length) rings.forEach((ring, index) => { if (handPlaced.has(worn[index]!)) handPlaced.add(ring) })
        // A Disk that stays may have new values
        if (rings.length < worn.length) ringCard.removeAt(worn.findIndex((ring, index) => { const now = rings[index]; return ring !== now && !(now && isDisk(ring) && isDisk(now)) }))
        setKnobs(group ? { ...kept, rings: rings.length ? rings : undefined } : { ...shared, ...kept, rings: rings.length ? rings : undefined }, settled)
        if (rings.length !== worn.length) ringCard.sync()
        if (repaint !== 'follow' || JSON.stringify(before) !== JSON.stringify(after)) {
            if (!group) moveTilt(turned)
            moveKnobs()
            if (repaint === 'reset') picker.close()
            const colors = palette.map((hex) => Color.fromHex(hex))
            if (past) {
                paletteUp().setColors(colors)
                keepPaint()
            } else paint(planet, colors)
            layerList.showColors()
        }
        if (settled) {
            if (framing() !== starFrame) refitScene()
            starFrame = null
            syncKnobs()
        }
        onEdit(settled)
    }
    const openPreset = (toSeed: number, preset: string | null, system?: RealId): void => {
        rollSeed(toSeed, preset, system, () => {
            phase = sharedPhase = 0
            onEdit(true)
        })
    }
    const openSystem = (toSeed: number, id: RealId): void => {
        const opening = systemCode().openingOf('star', toSeed, id, 'pair')
        const { system } = opening
        const first = system.bodies[0]!
        afterStars(typesIn(system), system, () => {
            const colors = restingColors(first)
            const { change, left, tilt: rolledTilt } = rollKnobs(first.type, colors, 'keep', seed, paletteHex(), toSeed, first.choice, true, opening)
            left.forEach(ringCard.removeAt)
            knobs = { ...knobs, rings: change.rings }
            phase = 0
            restage({
                system, first, colors, rings: change.rings ?? [],
                pose: { tilt: rolledTilt ?? tilt, tip: change.tip ?? knobs.tip, pivot: change.pivot ?? knobs.pivot },
            })
            companions?.land(null)
        })
    }
    const starOptions = <Choice extends AnyChoice>(type: StarTypeId): StarCardsOptions<Choice> => ({
        choice: () => choiceFor(type) as Choice,
        seed: seedUp,
        locked: locksOf(type),
        palette: paletteUp,
        cover: () => coverShown() ?? 0,
        rotation: () => {
            if (!knobs.group) return null
            const turns = planet.star?.stars?.turns(selected) ?? null
            return turns === null ? 'Locked to partner' : turns === 0 ? 'Still' : `${turns < 0 ? '↻' : '↺'} ${Math.abs(turns)} turn${Math.abs(turns) === 1 ? '' : 's'} an orbit`
        },
        system: () => companions?.system() ?? null,
        set: setStar,
        applyPreset: (preset) => { if (!companions?.dress(type, preset)) openPreset(modelOf(type).presets.find(({ id }) => id === preset)?.settings.seed ?? seed, preset) },
        applySystem: (id, first) => {
            if (type === planetId(planet)) openPreset(first, null, id)
            else openSystem(first, id)
        },
        erupt: () => { erupt(null) },
        buddy: () => ({ able: !knobs.group, knobs: knobs.buddy ?? NO_BUDDY, place: planet.star?.buddy() ?? null, away: buddyAway }),
        setBuddy: (part) => {
            const framed = framing()
            const buddy = { ...NO_BUDDY, ...knobs.buddy, ...part }
            setKnobs({ buddy: sameBuddy(buddy, NO_BUDDY) ? undefined : buddy }, true, syncBody)
            if (framing() !== framed) refitScene()
            const place = part.on ? planet.star?.buddy() : null
            if (place) {
                const baseScale = liveFramingScale(planet.metadata, camera.aspect, knobs, seed)
                if (isCropped(place, planetScaleOnStage(canvas.getBoundingClientRect(), baseScale, stageZoom.target(), camera.aspect), planet.pixels.value, stage)) stageZoom.fit()
            }
            onEdit(true)
        },
        onLock: () => { syncPaletteLock() },
    })
    const starCards: Partial<Record<StarTypeId, StarCards>> = {}
    let companions: Companions | null = null
    // loadType brings a star's cardCode before it can show
    const cardsOf = (type: StarTypeId): StarCards => starCards[type] ??= type === 'star' ? cardCode.star!.setupStarControls(starOptions<StarChoice>(type)) : cardCode.deadStar!.setupDeadControls(starOptions<RingedChoice>(type))
    const addCompanion = $<HTMLButtonElement>('companion-add')
    const syncCompanions = (): void => {
        $('companions').hidden = !planet.star
        const full = (knobs.group?.bodies.length ?? 1) > 2
        addCompanion.disabled = full
        addCompanion.dataset['tip'] = full ? 'addCompanionLimit' : 'addCompanion'
        // A disabled button shows no tip
        if (full) addCompanion.parentElement!.dataset['tip'] = 'addCompanionLimit'
        else delete addCompanion.parentElement!.dataset['tip']
        if (groupCards) companions ??= groupCards.createCompanions($('companion-cards'), companionsHost)
        companions?.sync()
    }

    const castNow = (): System => planet.star?.saved?.() ?? knobs.group!
    const typesIn = ({ bodies }: System): readonly StarTypeId[] => [...new Set(bodies.map((body) => body.type))]
    const afterLoad = (parts: readonly (Promise<unknown> | null)[], act: () => void): void => {
        const ticket = ++rollTicket
        const coming = parts.filter((each) => each !== null)
        rolling = coming.length > 0
        if (!rolling) return act()
        endLookup()
        Promise.all(coming).then(() => {
            if (ticket !== rollTicket) return
            rolling = false
            act()
        }, () => {
            if (ticket !== rollTicket) return
            rolling = false
            typeSelect.value = planet.metadata.name
            showSeed()
            syncKnobs()
            showLinkNote(STAR_OFFLINE)
        })
    }
    const afterStars = (types: readonly StarTypeId[], group: System | null, act: () => void): void => {
        afterLoad(types.map((type) => loadType(type, knobs.rings, group ?? undefined)), act)
    }
    /* Set the knobs, seed, and tilt first */
    const takePlanet = (name: string): void => {
        planet = cache.take(name, seed, knobs)
        standingLights = planet.lights?.get() ?? null
        typeSelect.value = name
        planet.pixels.value = Number(pixelsNumber.value)
        syncTilt()
        syncDither()
        liveView.show(planet)
        sharedPhase = linkPhase()
    }
    const restage = ({ system, first, colors, rings, pose, letters = new Map(system?.bodies.map(({ id }) => [id, id])), locks, selected: wanted }: Staged): void => {
        const { type, seed: toSeed } = first
        picker.close()
        cancelTurn()
        const framed = framing()
        const swaps = type !== planetId(planet) || (system === null) !== (knobs.group === undefined)
        const leaving = planetId(planet)
        const held = locks ?? [...letters].map(([old, now]) => [now, heldBy(knobs.group ? locksFor(old) : isStarType(leaving) ? locksOf(leaving) : () => false)] as const)
        selected = wanted ?? letters.get(selected) ?? 'a'
        asideLocks.clear()
        for (const [id, locked] of held) asideLocks.set(id, locked)
        if (toSeed !== seed) {
            if (!swaps) planet.reseed(toSeed)
            moveSeed(toSeed)
        }
        const gone = dropped(knobs.rings ?? [], rings)
        // More are missing when a seed brought others, and those wear no lock
        if (gone.length === (knobs.rings?.length ?? 0) - rings.length) gone.forEach(ringCard.removeAt)
        const { scale, detail, cover } = systemCode().shownOf(first)
        const change: Partial<PlanetKnobs> = {
            star: undefined, dead: undefined, buddy: undefined, group: system ?? undefined, tip: pose.tip, pivot: pose.pivot, rings: rings.length ? rings : undefined,
            ...(!system && { ...choiceKnob(type, first.choice), scale, detail, cover }),
        }
        tilt = pose.tilt
        if (swaps) {
            knobs = { ...knobs, ...change }
            takePlanet(PLANETS[type].name)
        } else {
            syncTilt()
            setKnobs(change)
        }
        paint(planet, colors.map((hex) => Color.fromHex(hex)))
        selectTicket += 1
        showLocks(asideOf(starUp()?.id ?? 'a'))
        layerList.rebuild()
        if (framing() !== framed) refitScene()
        syncKnobs()
        syncBody()
        stageZoom.syncMetrics()
        onEdit(true)
    }
    const editSystem = (next: System, settled: boolean): void => {
        starFrame ??= framing()
        setKnobs({ group: next }, settled)
        ringCard.sync()
        if (settled) settleSystem()
        else onEdit(false)
    }
    const settleSystem = (): void => {
        setKnobs({})
        if (starFrame !== null && framing() !== starFrame) refitScene()
        starFrame = null
        syncPose()
        onEdit(true)
    }
    const companionsHost: Parameters<NonNullable<typeof groupCards>['createCompanions']>[1] = {
        type: () => planetId(planet), seed: () => seed, knobs: () => knobs, pixels: () => planet.pixels.value, cast: castNow, palette: paletteHex, colors: (id) => (planet.star?.stars?.palette(id) ?? planet.palette).colors(),
        pose: () => poseOf(null),
        setPose: ({ tilt: turned, ...rest }, settled) => {
            gestures.stopSpin()
            if (turned !== undefined) moveTilt(turned)
            setKnobs(rest, settled)
            syncPose()
            ringCard.sync()
            onEdit(settled)
        },
        spin: () => -360 * (planet.star?.place().spin ?? 0),
        seeded: () => wearsSeededRings(),
        keepHands, unplaced, locks: locksFor, loaded: (type) => cardCode[type] !== undefined,
        after: afterStars, restage, edit: editSystem, settle: settleSystem,
        burst: (id) => { planet.star?.erupt(null, id) },
        selected: () => starUp()?.id ?? '', pick: selectStar, tabs: $('tabs'), stage, stillMotion, add: addCompanion,
    }
    const addStar = (): void => {
        const type = planetId(planet)
        if (!isStarType(type)) return
        afterLoad([loadGroups(type), groupCards ? null : loadGroupCards()], () => {
            syncCompanions()
            companions!.join()
        })
    }
    addCompanion.addEventListener('click', addStar)
    const starStanding = () => {
        const type = typeUp()
        return isStarType(type) ? standingOf(type, seedUp(), choiceFor(type)) : { ...knobs, tilt }
    }
    const starShell = setupStarShell({
        palette: paletteUp,
        moved: (id) => ((id === 'scale' || id === 'detail' ? surfaceOf()[id] : poseOf(starUp()?.id ?? null)[id]) - starStanding()[id]) % 360 !== 0,
        release: (id) => {
            const { [id]: standing } = starStanding()
            gestures.stopSpin()
            if (knobs.group || id !== 'tilt') setShown({ [id]: id === 'pivot' || id === 'tilt' ? wrapDegrees(standing) : standing })
            else {
                setKnobs({})
                moveTilt(wrapDegrees(standing))
            }
            syncKnobs()
            onEdit(true)
        },
    })
    const settleGas = (framed: string): void => {
        layerList.rebuild()
        if (framing() !== framed) refitScene()
        syncKnobs()
        syncBody()
        onEdit(true)
    }
    const applyGasPreset = (preset: GasPreset): void => {
        const framed = framing()
        if (terrainLock.locked() && knobs.cover === null) setKnobs({ cover: planet.cover() })
        const { gas, scale, detail, cover, ring, tilt: presetTilt, tip } = preset
        const worn = knobs.rings ?? []
        const ringLocked = ringCard.locked(0)
        // A seed's outer rings are placed around its first one.
        const outer = worn.slice(1)
        const others = wearsSeededRings() && !outer.some((_, index) => ringCard.locked(index + 1)) ? [] : outer
        const rings = ringLocked ? worn : [...(ring ? [ring] : []), ...others]
        reseed(preset.seed)
        if (!poseLock.locked()) moveTilt(presetTilt)
        if (!ringLocked && !ring && worn.length) ringCard.removeAt(0)
        else if (!ringLocked) ringCard.clearCustomAt(0)
        setKnobs({
            gas: keepLocked(gas, knobs.gas, gasControls.locked),
            ...(!terrainLock.locked() && {
                scale, detail, cover,
                ...(!atmosphereHeld && { atmosphere: atmosphereKnob('gasGiant1', seededBody('gasGiant1', preset.seed).atmosphere) }),
            }),
            ...(!poseLock.locked() && { tip }),
            rings: rings.length ? rings : undefined,
        })
        const given = presetLights(preset, standingLights?.[0]?.position ?? [0, 0])
        const kept = lights.filter((light) => light.locked)
        const placed = given.map((light, index) => lights[index]?.locked ? lights[index] : editorLight(light, lights[index]?.id))
        setLights([...placed, ...kept.filter((light) => !placed.includes(light))].slice(0, MAX_LIGHTS))
        const gasHex = GAS_PALETTES[preset.colors]
        planet.palette.setColors([...gasHex, ...atmosphereColorsFor('gasGiant1', gasHex)].map((hex) => Color.fromHex(hex)))
        resetAtmoBasis()
        settleGas(framed)
    }
    $('palette-random').addEventListener('click', recolor(() => {
        paletteUp().randomize()
        resetAtmoBasis()
    }))
    $('palette-reset').addEventListener('click', recolor(() => {
        paletteUp().reset()
        resetAtmoBasis()
    }))
    const paletteDialog = setupPaletteDialog({
        read: activePalette,
        apply: (colors) => {
            recolor(() => {
                const palette = paletteUp()
                const current = palette.colors()
                palette.setColors(colors.length < current.length ? [...colors, ...current.slice(colors.length)] : colors)
            })()
        },
    })

    const syncWorld = (): void => {
        const { recipe } = world
        typeSelect.value = planet.metadata.name
        showSeed()
        syncPixels(recipe.pixels)
        tilt = recipe.body.rotation
        syncTilt()
        ringBasis = { seed, palette: paletteHex() }
        seededRingMatches = new WeakSet()
        moveSpeed(world.speed)
        phase = ((startPhase(world) % PHASE_WRAP) + PHASE_WRAP) % PHASE_WRAP
        sharedPhase = world.framed ? recipe.body.phase : linkPhase()
        ditherInput.value = liveDitherOf(world)
        caToggle.checked = world.aberration
        syncAberration()
        backgroundSelect.value = background.mode
        syncPlanetControls()
        syncAtmoBasis()
    }
    syncWorld()

    const liveExportCanvasSize = (): { width: number, height: number } => {
        // Tucking the panel away grows the stage, and the size behind a link must not follow it.
        const block = Math.round(parseFloat(getComputedStyle(stage).getPropertyValue('--live-block')))
        const aspect = stage.clientWidth / Math.max(1, block > 0 ? block : stage.clientHeight)
        return aspect >= 1
            ? { width: 1920, height: Math.max(1, Math.round(1920 / aspect)) }
            : { width: Math.max(1, Math.round(1920 * aspect)), height: 1920 }
    }
    const autoCanvas = (type: PlanetTypeId, pixels: number, frameKnobs: PlanetKnobs | undefined, frameSeed: number): SceneRecipeV3['canvas'] =>
        openingCanvas(type, pixels, liveExportCanvasSize(), frameKnobs, frameSeed)
    const frameZoom = (canvasSize: SceneRecipeV3['canvas']): ExportScale => loadedScene?.export.zoomPicked
        ? loadedScene.export.scale
        : openingZoom(planetId(planet), planet.pixels.value, canvasSize, knobs, seed)
    const openingExport = (type: PlanetTypeId): SceneRecipeV3['export'] => ({ ...START_WORLD.recipe.export, ...openingFrames(type) })
    const makeCurrentRecipe = (): SceneRecipeV3 => {
        // A closed composer holds an older scene.
        const source = isComposing() ? composer?.recipe() ?? null : null
        const frame = source ?? loadedScene
        const canvasSize = frame?.canvas ?? autoCanvas(planetId(planet), planet.pixels.value, knobs, seed)
        const spin = -360 * (planet.star?.place().spin ?? 0)
        // A composition keeps its saved way, but a hole's gas must wind the way that it turns
        const { counterclockwise, ...settings } = loadedScene?.export ?? openingExport(planetId(planet))
        const back = loadedScene && !planet.byPivot ? counterclockwise : turnsBack()
        const ringClock = source ? source.body.ringClock : knobs.rings?.length ? planet.star?.ringClock() : undefined
        const recipe: SceneRecipeV3 = {
            schema: 'pixelplanetsplus-scene@3',
            celestialType: planetId(planet),
            canvas: canvasSize,
            body: withLights({
                center: frame?.body.center ?? [0.5, 0.5],
                phase: source?.body.phase ?? sharedPhase,
                rotation: tilt,
                light: null,
                ...(ringClock?.some(Boolean) && { ringClock }),
            }, source ? lightsOf(source) : planet.lights ? lights.map(({ id: _id, locked: _locked, ...light }) => light) : null),
            seed,
            pixels: planet.pixels.value,
            palette: [planet.palette.colors().map((color) => color.toHex())],
            layers: planet.metadata.layers.map((layer, index) => ({ id: layer.node, visible: planet.group.children[index]?.visible ?? true })),
            dither: true,
            knobs: knobsFor(planetId(planet), knobs.group ? { ...knobs, group: planet.star?.saved?.() ?? knobs.group, rings: planet.star?.savedRings?.() ?? knobs.rings } : spin === 0 ? knobs : { ...knobs, pivot: (Math.round(knobs.pivot + spin) + 360) % 360 }),
            ...(planet.lights && !isDefaultLook(look) && { look }),
            backdrop: frame?.backdrop ?? liveBackdropRecipe(background.mode, backgroundSeed, 0),
            export: source?.export ?? {
                ...settings, scale: frameZoom(canvasSize), ...(back && { counterclockwise: true as const }),
            },
            effects: frame?.effects ?? [],
        }
        return withDither(recipe, frame ? ditherModeOf(frame) : ditherInput.value as DitherMode)
    }
    const currentPayload = (): string => {
        const recipe = makeCurrentRecipe()
        const aberration = caToggle.checked
        return encodeShare(loadedScene ? { framed: true, speed: phaseSpeed(), aberration, livePhase: linkPhase(), liveDither: ditherInput.value as DitherMode, recipe }
            : { framed: false, speed: phaseSpeed(), aberration, recipe: { ...recipe, body: { ...recipe.body, phase: linkPhase() } } })
    }
    const packed = (): string | null => {
        try {
            const payload = currentPayload()
            if (!isPayload(payload)) throw new RangeError(`${payload.length} characters`)
            return payload
        } catch (error: unknown) {
            console.error('This planet does not fit in a link.', error)
            return null
        }
    }
    const startPayload = encodeShare(START_WORLD)
    // An untouched planet keeps the address it was opened with.
    let addressPayload: string | null = null
    let addressTimer = 0
    let addressHeld = false
    let openTicket = 0
    let seenAddress = openingAddress
    let lookingUp = false
    let lookupSettled: Promise<void> = Promise.resolve()
    let settleLookup = (): void => {}
    const startLookup = (): void => {
        settleLookup()
        lookupSettled = new Promise((resolve) => { settleLookup = resolve })
    }
    const settled = async (): Promise<void> => {
        while (lookingUp) await lookupSettled
    }
    const endLookup = (): void => {
        lookingUp = false
        settleLookup()
        openTicket += 1
        showLinkNote(null)
    }
    // An edit during a code lookup cancels it; a spin that changes no link doesn't count.
    const keepEdits = (): void => {
        if (!lookingUp || addressHeld || packed() === addressPayload) return
        endLookup()
    }
    // Typed text changes the link only on commit, but a draft cancels a lookup too.
    const typedField = (target: EventTarget | null): boolean => target instanceof HTMLTextAreaElement
        || (target instanceof HTMLInputElement && ['text', 'number', 'search'].includes(target.type))
    document.addEventListener('input', (event) => { if (lookingUp && !addressHeld && typedField(event.target)) endLookup() }, true)
    const writeAddress = (): void => {
        window.clearTimeout(addressTimer)
        if (addressHeld) return
        const payload = packed()
        if (payload === null || payload === addressPayload) return
        const address = new URL(withPayload(location.href, payload === startPayload ? null : payload), location.href).href
        try {
            history.replaceState(null, '', address)
        } catch (error: unknown) {
            console.info('The address could not be updated yet.', error)
        }
        seenAddress = location.href
        // Past a few writes a second Safari throws and Chromium ignores the call, so it tries again.
        if (location.href === address) addressPayload = payload
        else addressTimer = window.setTimeout(writeAddress, 1000)
    }
    const scheduleAddress = (): void => {
        keepEdits()
        window.clearTimeout(addressTimer)
        addressTimer = window.setTimeout(writeAddress, 300)
    }
    // A reload right after a finished edit must not lose it
    const commitAddress = (): void => {
        keepEdits()
        writeAddress()
    }
    let beforeComposing: { recipe: SceneRecipeV3, scene: SceneRecipeV3 | null, phase: number } = { recipe: START_WORLD.recipe, scene: loadedScene, phase: sharedPhase }
    // livePhase is the phase the composer didn't choose
    const customFrame = (recipe: SceneRecipeV3, livePhase: number): boolean => {
        const { canvas: size, body, backdrop: { base, stars }, export: settings, effects } = recipe
        const live = autoCanvas(recipe.celestialType, recipe.pixels, recipe.knobs, recipe.seed)
        const aberration = chromaticAberrationSetting(effects)
        return size.width !== live.width || size.height !== live.height
            || body.center.some((value) => value !== 0.5)
            || body.phase !== livePhase
            || base.kind === 'solid' || (base.kind === 'gradient' && base.phase !== 0)
            || (stars !== null && (stars.density !== 1 || stars.brightness !== 1 || stars.starScale !== 1 || stars.specialStarMix !== 0.5))
            || settings.zoomPicked === true || settings.scale !== openingZoom(recipe.celestialType, recipe.pixels, size, recipe.knobs, recipe.seed)
            || (Object.keys(settings) as (keyof typeof settings)[]).some((key) => key !== 'scale' && key !== 'zoomPicked' && key !== 'counterclockwise' && settings[key] !== openingExport(recipe.celestialType)[key])
            || (aberration !== null && aberration !== caToggle.checked) || ditherModeOf(recipe) !== ditherInput.value
    }
    // A spinning stage has no phase to compare, so the caller names one.
    const plainPhase = (spinning: number): number => phaseSpeed() === 0 ? linkPhase() : spinning
    const dropPlainScene = (): void => {
        if (!loadedScene || isComposing()) return
        const recipe = makeCurrentRecipe()
        if (!customFrame(recipe, plainPhase(recipe.body.phase))) loadedScene = null
    }
    const adoptComposerRecipe = (recipe: SceneRecipeV3): void => {
        const { buddy } = recipe.knobs ?? {}
        if (buddy && knobs.buddy && !sameBuddy(buddy, knobs.buddy)) setKnobs({ buddy })
        const untouched = JSON.stringify(recipe) === JSON.stringify(beforeComposing.recipe)
        // The stage holds still while composing, so plainPhase reads it as it stood at opening.
        loadedScene = untouched ? beforeComposing.scene : customFrame(recipe, beforeComposing.scene ? plainPhase(0) : beforeComposing.recipe.body.phase) ? recipe : null
        sharedPhase = untouched ? beforeComposing.phase : recipe.body.phase
        const moved = lightsOf(recipe)
        if (moved && planet.lights && !sameLights(moved, lights)) {
            lights = lights.map((light, index) => ({ ...light, position: moved[index]?.position ?? light.position }))
            planet.lights.set(lights)
        }
        const mode = backgroundModeForRecipe(recipe.backdrop)
        const starSeed = recipe.backdrop.stars?.seed ?? backgroundSeed
        if (mode === background.mode && starSeed === backgroundSeed) return
        backgroundSeed = starSeed
        const outgoing = background
        background = safeBackground(mode, backgroundSeed)
        outgoing.dispose()
        background.resize(stage.clientWidth, stage.clientHeight, planet.pixels.value)
        backgroundSelect.value = background.mode
    }
    let composer: SceneComposer | null = null
    let composerLoading: Promise<SceneComposer> | null = null
    const loadComposer = (): Promise<SceneComposer> => {
        composerLoading ??= import('./export/composer').then(({ createSceneComposer }) => {
            composer = createSceneComposer({
                viewSize: autoCanvas,
                gpu,
                currentRecipe: makeCurrentRecipe,
                liveChromaticAberration: () => caToggle.checked,
                isLightLocked: (index) => lights[index]?.locked ?? false,
                pickColor: (trigger, request) => { picker.open(trigger, request) },
                setPixels: (pixels) => {
                    if (!motionLock.locked()) syncPixels(pixels)
                    return planet.pixels.value
                },
                pixelsLocked: () => motionLock.locked(),
                onRecipeChange: (recipe, finished) => {
                    adoptComposerRecipe(recipe)
                    if (finished) commitAddress()
                    else scheduleAddress()
                },
                onClose: (recipe, changed) => {
                    if (!changed) return
                    adoptComposerRecipe(recipe)
                    commitAddress()
                },
            })
            return composer
        }).catch((error: unknown) => {
            composerLoading = null
            throw error
        })
        return composerLoading
    }
    const exportFormats = $('export-formats')
    const exportOpening = $('export-opening')
    let exportFormat: ComposerFormat = 'png'
    const openComposer = (): void => {
        exportOpening.hidden = false
        exportOpening.textContent = 'Opening the export tools…'
        loadComposer().then((loaded) => {
            if (tabs.current !== 'export' || isComposing()) return
            // The stage keeps its pointer capture behind the composer.
            endTurn()
            clearSafariGesture()
            stageZoom.pause()
            // The recipe's Pivot holds the turn of this very phase.
            if ((planet.star || planet.byPivot) && !loadedScene) sharedPhase = linkPhase()
            loaded.open(exportFormat)
            syncZoomOverlay()
            exportOpening.hidden = true
            beforeComposing = { recipe: loaded.recipe(), scene: loadedScene, phase: sharedPhase }
        }).catch((error: unknown) => {
            console.error('Export tools failed to load.', error)
            exportOpening.textContent = 'The export tools could not load. Check your connection, then pick a format to try again.'
        })
    }
    exportFormats.addEventListener('click', (event) => {
        const format = event.target instanceof Element ? event.target.closest<HTMLElement>('button')?.dataset['value'] : undefined
        if (!format) return
        if (isComposing()) {
            if (format === exportFormat) return
            // Closing sends the last session's edits to the link.
            picker.close()
            composer?.close()
            syncZoomOverlay()
        }
        pressSegment(exportFormats, format)
        exportFormat = format as ComposerFormat
        openComposer()
    })

    let tabBeforeExport = 'world'
    onTabChange = (name, previous) => {
        picker.close()
        if (previous === 'export') {
            if (isComposing()) composer?.close()
            syncZoomOverlay()
            stageZoom.syncMetrics()
        } else {
            tabBeforeExport = previous
        }
        if (name === 'export') openComposer()
    }
    if (tabs.current === 'export') openComposer()
    for (const type of ['pointerenter', 'focus', 'pointerdown']) {
        $('tab-export').addEventListener(type, () => { loadComposer().catch(() => {}) }, { once: true })
    }

    const liveControls = [typeSelect, pixelsInput, pixelsNumber, speedInput, tiltInput, tipInput, pivotInput, scaleInput, detailInput, coverInput, ringRollInput, ringPitchInput, ...Object.values(poseInputs), ditherInput, caToggle, ...Object.values(lookInputs), ...ashInputs.map(([, input]) => input), capsInput, capSizeInput, hazeInput, thicknessInput, backgroundSelect, seedInput]
    for (const control of liveControls) {
        control.addEventListener('input', () => { onEdit(false) })
        control.addEventListener('change', () => { onEdit(true) })
    }
    for (const button of [$('seed-reroll'), coverReset]) button.addEventListener('click', () => { onEdit(true) })
    addressPayload = packed()

    const openWorld = (next: SharedWorld): void => {
        const hadFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        dropRoll()
        // Closing the composer commits its edits, which belong to the last address.
        addressHeld = true
        picker.close()
        paletteDialog.close()
        if (tabs.current === 'export') tabs.select(tabBeforeExport)
        addressHeld = false
        cancelTurn()
        shownSpan = null
        putAway = {}
        atmosphereHeld = false
        lockedAtmosphere = null
        heldAsh = {}
        lockedAsh = {}
        gasControls.unlock()
        pulsarControls.unlock()
        holeCards?.unlock()
        for (const cards of Object.values(starCards)) cards.setLocks(() => false)
        asideLocks.clear()
        companions?.forget()
        for (const lock of Object.values(companions?.locks ?? {})) lock.set(false)
        ringCard.unlock()
        ringCard.clearCustom(true)
        for (const lock of [poseLock, terrainLock, motionLock, paletteLock]) lock.set(false)
        paletteLocked.clear()
        for (const type of Object.keys(heldColors) as PlanetTypeId[]) delete heldColors[type]
        const outgoing = background
        world = next
        pendingStyle = undefined
        planet = createStartPlanet()
        background = safeBackground(backgroundModeForRecipe(next.recipe.backdrop), backgroundSeed)
        liveView.show(planet)
        outgoing.dispose()
        syncWorld()
        window.clearTimeout(addressTimer)
        addressPayload = packed()
        const focused = document.activeElement
        const lost = !(focused instanceof HTMLElement) || focused === document.body || focused.getClientRects().length === 0 || focused.matches(':disabled')
        if (hadFocus && lost) $(`tab-${tabs.current}`).focus()
    }
    const follow = async (opened: Promise<Opened>): Promise<void> => {
        const ticket = ++openTicket
        dropRoll()
        typeSelect.value = planet.metadata.name
        // The last address's unwritten edits must not land on this one.
        addressHeld = true
        endTurn()
        addressHeld = false
        window.clearTimeout(addressTimer)
        addressPayload = packed()
        lookingUp = true
        startLookup()
        try {
            const { world: next, problem } = await opened
            if (ticket !== openTicket) return
            lookingUp = false
            if (next) openWorld(next)
            showLinkNote(problem)
        } finally {
            if (ticket === openTicket) {
                lookingUp = false
                settleLookup()
            }
        }
    }
    // popstate fires first and always counts, since two entries can share an address.
    const followAddress = (event?: Event): void => {
        if (event?.type === 'hashchange' && location.href === seenAddress) return
        seenAddress = location.href
        void follow(openAddress())
    }
    window.addEventListener('hashchange', followAddress)
    window.addEventListener('popstate', followAddress)
    // A link pasted during startup fired no listener.
    if (location.href !== openingAddress) followAddress()
    else if (!onTime) void follow(opening)
    return { payload: currentPayload, settled }
}

const panelStacked = (): boolean => $('control-panel').offsetTop > $('stage').offsetTop
const tuckPanel = (tuck: boolean): void => {
    const panel = $('control-panel')
    if (panel.hasAttribute('data-tucked') === tuck) return
    const list = $('tabs')
    const from = list.getBoundingClientRect().top
    panel.toggleAttribute('data-tucked', tuck)
    for (const tab of list.children) tab.ariaExpanded = tuck && tab.ariaSelected === 'true' ? 'false' : null
    const by = from - list.getBoundingClientRect().top
    if (stillMotion.matches || !by) return
    for (const element of [list, $('panel-scroll')]) {
        element.animate({ translate: [`0 ${by}px`, '0 0'] }, { duration: 180, easing: 'steps(8)' })
    }
}

// init replaces this; tabs work while the planet starts.
let onTabChange = (_name: string, _previous: string): void => {}
const tabs = setupTabs($('tabs'), (name, previous) => {
    $('panel-scroll').scrollTop = 0
    $('control-panel').scrollTop = 0
    tuckPanel(false)
    onTabChange(name, previous)
}, () => {
    if (panelStacked()) tuckPanel(!$('control-panel').hasAttribute('data-tucked'))
})
window.addEventListener('resize', () => { if (!panelStacked()) tuckPanel(false) })
// A real #control-panel link would replace the shared planet in the address.
$('skip').addEventListener('click', () => { $(`tab-${tabs.current}`).focus() })
setupThemes($<HTMLButtonElement>('theme'))
setupTooltips()
setupSections(document)
setupSliders(document)
setupSelects(document)

const loading = createLoading()
const started = init()
wireCopyLink(started)
started.catch((err: unknown) => {
    loading.dispose()
    const placeholder = document.getElementById('stage-placeholder')
    if (placeholder) {
        placeholder.hidden = false
        placeholder.textContent = WebGL.isWebGL2Available() ? 'renderer failed to start, check the console'
            : 'This browser has WebGL turned off, so nothing can draw here. Restart the browser, or turn on hardware acceleration in its settings.'
    }
    console.error(err)
})
