import { LinearSRGBColorSpace, Mesh, PerspectiveCamera, type Material, type WebGPURenderer } from 'three/webgpu'
import { createBackground, type BackgroundMode } from './background'
import { completePipelines, createGpuContext, deviceLoss, onDeviceLoss, type GpuHost } from './gpu'
import { createLiveView, type LiveView } from './liveView'
import { createPlanetCache } from './planetCache'
import { createLoading, type LoadingKey } from './ui/loading'
import { Color } from './palette'
import { BROWSER_STILL_LIMIT } from './export/preflight'
import { createThrottle } from './throttle'
import { $, moveSlider, showReadout, signed, type OnEdit } from './editor/controls'
import { createLayerList } from './editor/layerList'
import { createLightCards, type EditorLight } from './editor/lightCards'
import { createRingCards } from './editor/ringCard'
import { createSectionLock } from './editor/sectionLock'
import { setupPulsarControls } from './editor/pulsarControls'
import { setupGasControls } from './editor/gasControls'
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
import { bodyFrameCells, bodyFrameExtent, lightUvToBodyLocal, liveFramingScale, snapLight, tiltRadians } from './export/layout'
import { ditherModeOf, lightsOf, sameLights, withDither, withLights } from './export/sceneLook'
import { openingCanvas, openingZoom } from './export/openingZoom'
import type { BackdropV2, ExportScale, SceneRecipeV3 } from './export/types'
import { chromaticAberrationSetting, withChromaticAberration } from './export/effects'
import { ShareLinkError, decodeShare, defaultWorld, encodeShare, type SharedWorld } from './share/codec'
import { createLinkActions, lookupCode, openingMessage, shortCodesOn } from './share/linkActions'
import { readShareLink, withPayload } from './share/links'
import { PLANET_FACTORIES, createPlanet, type PlanetRuntime } from './tsl/registry'
import { atmosphereActive, atmosphereColorsFor, canHaveAtmosphere, defaultAtmosphere } from './tsl/atmosphereSpec'
import { ASH_SLIDERS, ashOverrides, seededAsh, type AshSettings } from './tsl/ashSpec'
import { BUILD_ERROR } from './tsl/rock/body'
import { effectiveLights } from './tsl/lightRig'
import {
    DEFAULT_KNOBS, DEFAULT_LOOK, KNOB_LIMITS, MAX_LIGHTS, defaultLight, hundredths, isDefaultLook, tipLimits,
    type DitherMode, type LightSource, type PlanetKnobs,
} from './tsl/settings'
import { DEFAULT_PULSAR, seededPulsar } from './tsl/pulsar/spec'
import {
    GAS_PALETTES, keepLocked, presetLights, seededGiant, type GasPreset,
} from './tsl/planets/gasGiantSpec'
import { seededBody } from './tsl/seededBody'
import { seededRing, seededRings } from './tsl/ring/seeded'
import { sameRing, seededRingColors, type RingSpec, type StyleId } from './tsl/ring/spec'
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
const PALETTE_LOCKS: readonly PlanetTypeId[] = ['evaporite', 'star']

/* The seed a type opens with until one is rolled or typed */
const openingSeed = (type: PlanetTypeId): number => type === 'gasGiant1' ? 69420 : 1
const START_WORLD: SharedWorld = {
    ...defaultWorld('islands', openingSeed('islands')),
    ...(stillMotion.matches && { speed: 0 }),
}

/* A recipe keeps only the knobs its type uses. */
const knobsFor = (type: PlanetTypeId, { pulsar, gas, atmosphere, ash, ...knobs }: PlanetKnobs): PlanetKnobs => ({
    ...knobs,
    ...(canHaveAtmosphere(type) && atmosphere !== undefined && atmosphere !== defaultAtmosphere(type) && { atmosphere }),
    ...(type === 'pulsar' && pulsar && { pulsar }),
    ...(type === 'gasGiant1' && gas && { gas }),
    ...(type === 'lavaWorld' && ash && { ash }),
})

interface Opened {
    world: SharedWorld | null
    problem: string | null
}

const openPayload = (payload: string): Opened => {
    try {
        return { world: decodeShare(payload), problem: null }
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
    /* Resolves once no code lookup is pending */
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

// The live view has no solid base, so a solid export backdrop shows as its star layer (or none).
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
// ms between canvas reconfigures, which hang Firefox before 155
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
    // three.js can fall back to WebGL unprompted, and WebGPU is never retried after that.
    let rendererWasForced = initialized.forced || backendOf(renderer) === 'webgl'
    const configureRenderer = (candidate: WebGPURenderer): void => {
        // Legacy r139 wrote gl_FragColor straight to canvas; linear output matches the look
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
    let liveView: LiveView = createLiveView(camera, cache.retire)

    let world = START_WORLD
    // The frame and backdrop a composer session or its link left behind; null while the live ones say it all.
    let loadedScene: SceneRecipeV3 | null = null
    let seed = world.recipe.seed
    let backgroundSeed = seed
    let knobs = DEFAULT_KNOBS
    let look = DEFAULT_LOOK
    // Null on self-lit types, which keep `lights` for the next lit type.
    let standingLights: readonly LightSource[] | null = null
    let lights: readonly EditorLight[] = []
    const createStartPlanet = (): PlanetRuntime => {
        const { recipe } = world
        loadedScene = world.framed ? recipe : null
        seed = recipe.seed
        backgroundSeed = recipe.backdrop.stars?.seed ?? seed
        knobs = recipe.knobs ?? DEFAULT_KNOBS
        look = recipe.look ?? DEFAULT_LOOK
        const created = createPlanet(PLANETS[recipe.celestialType].name, seed, knobs)
        // Started now so a failure reaches the build note.
        created.solid?.ready().catch(() => {})
        standingLights = created.lights?.get() ?? null
        lights = (lightsOf(recipe) ?? standingLights ?? [defaultLight([0, 0])]).map((light, index) => editorLight(light, lights[index]?.id))
        created.lights?.set(lights)
        created.setLook(look)
        created.pixels.value = recipe.pixels
        created.rotation.value = tiltRadians(recipe.body.rotation)
        created.setDither(liveDitherOf(world))
        created.updateTime(startPhase(world))
        created.palette.setColors(recipe.palette.flat().map(Color.fromHex))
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
            const pixels = planet.pixels.value
            const cells = bodyFrameCells(planet.metadata, pixels, currentKnobs)
            const tiltDegrees = -planet.rotation.value * 180 / Math.PI
            return {
                extent: bodyFrameExtent(planet.metadata, pixels, currentKnobs),
                baseScale: liveFramingScale(planet.metadata, camera.aspect, currentKnobs),
                stageAspect: camera.aspect,
                frameCells: cells,
                bufferHeight,
                fitHalf: visibleSceneHalfExtents(
                    planet.metadata, pixels, currentKnobs, tiltDegrees,
                    (index) => planet.group.children[index]?.visible ?? true,
                ),
            }
        },
        reducedMotion: () => stillMotion.matches,
        onChange: (zoom, target, [min, max], { fitted: atFit, atDefault, resting }) => {
            liveView.setZoom(zoom, target, resting)
            const text = formatZoom(zoom)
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
            // Keep keyboard focus inside the control when a button disables itself at its stop.
            if (active === zoomOutButton && atMin) focusFallback([zoomInButton, zoomResetButton, zoomFitButton])
            else if (active === zoomInButton && atMax) focusFallback([zoomOutButton, zoomFitButton, zoomResetButton])
            else if (active === zoomFitButton && atFit) focusFallback([zoomResetButton, zoomInButton, zoomOutButton])
            else if (active === zoomResetButton && atDefault) focusFallback([zoomFitButton, zoomInButton, zoomOutButton])
        },
    })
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
    // Android keyboards can resize the visual viewport without firing the observer, wedging the stage.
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
            // The editor stays live during recovery, so a type change can start another batch before anything draws.
            do await Promise.race([liveView.build(candidate), late])
            while (!liveView.render(candidate))
        } finally {
            window.clearInterval(timer)
        }
        // The loss handler installs after this frame, so a loss while waiting goes to the fallback.
        await Promise.race([new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve() }) }), deviceLoss(candidate)])
    }

    // A WebGPU first frame that fails or stalls starts over on forced WebGL; beforeWebGL runs between the two renderers.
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
        liveView = createLiveView(camera, cache.retire)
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

    // Pointer events go to the stack, which outlives a canvas that recovery replaces.
    canvasStack.style.touchAction = 'none'
    // The pulsar's live loops divide it (LIVE_LOOP and CALM_LOOP in tsl/pulsar/motion.ts), and so does each stillSpan.
    const PHASE_WRAP = 1_000

    // CSS px per planet width on each axis of the last blitted frame.
    const presentedScale = (rect: DOMRect): StageScale => {
        const shown = liveView.presented()
        if (shown) return planetScaleOnStage(rect, shown.baseScale, shown.zoom, shown.aspect)
        return planetScaleOnStage(rect, liveFramingScale(planet.metadata, camera.aspect, planet.knobs()), stageZoom.current(), camera.aspect)
    }
    // Screen y-down matches the shaders' Godot UV space, so no flip anywhere.
    const quadUvFromPointer = (point: { readonly clientX: number, readonly clientY: number }): { x: number, y: number } | null => {
        const rect = canvas.getBoundingClientRect()
        return pointerToBodyUv(point.clientX, point.clientY, rect, presentedScale(rect))
    }
    /* The nearest spot on the stage, on both axes or only `axis`; unchanged before the stage has a size. */
    const toStage = (position: readonly [number, number], axis?: 0 | 1, scaleOverride?: StageScale): [number, number] => {
        const rect = canvas.getBoundingClientRect()
        return clampBodyLocalToStage(position, rect, scaleOverride ?? presentedScale(rect), axis)
    }
    /* Keeps a moved light on the stage, where a drag can reach it again. A resize leaves stored lights where they are. */
    const onStage = (position: readonly [number, number], axis?: 0 | 1): [number, number] => snapLight(toStage(position, axis))
    // Keyboard moves widen reach when zoomed out without pulling lights inward while zoomed in.
    const onStageForKeys = (position: readonly [number, number], axis?: 0 | 1): [number, number] => {
        const rect = canvas.getBoundingClientRect()
        const shown = liveView.presented()
        const activeShown = shown?.planet === planet ? shown : null
        const baseScale = activeShown ? activeShown.baseScale : liveFramingScale(planet.metadata, camera.aspect, planet.knobs())
        const aspect = activeShown ? activeShown.aspect : camera.aspect
        const zoom = Math.min(DEFAULT_ZOOM, activeShown ? activeShown.zoom : stageZoom.current())
        return snapLight(toStage(position, axis, planetScaleOnStage(rect, baseScale, zoom, aspect)))
    }

    const dragLight = (id: number, uv: { x: number, y: number }): void => {
        const position = onStage(lightUvToBodyLocal([uv.x, uv.y]))
        setLights(lights.map((light) => light.id === id ? { ...light, position } : light))
    }
    // Lit lights go first, since moving an unlit one shows nothing.
    const nearestLight = (uv: { x: number, y: number }): number | null => {
        const free = lights.filter((light) => !light.locked)
        const shining = new Set(effectiveLights(free).map(({ light }) => light))
        const lit = free.filter((light) => shining.has(light))
        // Measured to the stage's edge for a light beyond it, so a narrowed window can still reach it.
        const away = ({ position }: EditorLight): number => {
            const [x, y] = toStage(position)
            return Math.hypot(x + 0.5 - uv.x, y + 0.5 - uv.y)
        }
        return (lit.length > 0 ? lit : free).sort((a, b) => away(a) - away(b))[0]?.id ?? null
    }

    // Phase is Godot's seconds; slider 0.1 means 1×, one surface wrap per 25 s.
    let speed = 0
    // Wrapped at PHASE_WRAP so any finite link phase stays precise in float math.
    let phase = 0
    // The latest live spin or composer edit, which framed links and stills carry
    let sharedPhase = 0
    let last = -1

    // Degrees, as the Tilt slider and body.rotation hold it
    let tilt = 0
    const turnSolid = (dx: number, dy: number): void => {
        if (!planet.solid || poseLock.locked()) return
        const { roll, pitch, yaw } = planet.solid.drag(dx, dy)
        knobs = { ...knobs, tip: pitch, pivot: yaw }
        // The body holds its exact turn until it rests, and reads Tilt again then.
        tilt = roll
        syncTilt()
        syncPose()
    }
    // Links carry whole degrees, so a solid body at rest takes the pose its sliders show.
    // A turn that crossed Tip 0 kept the tipped shaders, so settling picks the exact ones.
    const restBody = (): void => {
        setKnobs({})
        sharedPhase = linkPhase()
        commitAddress()
    }
    const endTurn = (): void => {
        const turning = gestures.held() === 'spin' || gestures.coasting()
        gestures.cancel()
        if (turning) restBody()
    }

    const gestures = setupStageGestures({
        stack: canvasStack,
        planet: () => planet,
        uvAt: quadUvFromPointer,
        canDrag: () => liveView.presented()?.planet === planet,
        pose: () => ({ tilt, tip: knobs.tip }),
        // A type that never tips only spins under a drag.
        poseHeld: () => {
            const [low, high] = tipLimits(planetId(planet))
            return poseLock.locked() || low === high
        },
        turnsAsDisc: () => planet.turnsAsDisc,
        tipLimits: () => tipLimits(planetId(planet)),
        turnPhase: (delta) => { phase = (phase + delta + PHASE_WRAP) % PHASE_WRAP },
        turnSolid,
        setPose: (next) => {
            const tiltChanged = next.tilt !== tilt
            const tipChanged = next.tip !== knobs.tip
            if (!tiltChanged && !tipChanged) return
            if (tiltChanged) {
                tilt = next.tilt
                syncTilt()
            }
            if (tipChanged) setKnobs({ tip: next.tip }, false)
            else stageZoom.syncMetrics()
            syncPose()
            ringCard.sync()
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

    // Safari fires non-standard gesture events alongside Ctrl-wheel for one pinch; pick gesture events and swallow duplicates.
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
            : drawing ? pendingStyle ?? 'planet'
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
        note.textContent = "This planet's shaders failed to build on this device."
        $('stage-notes').appendChild(note)
    }

    // What the frame on screen was drawn from; empty forces the next draw.
    let drawn: readonly unknown[] = []
    let drawnTarget: readonly unknown[] = []

    const animate = (timeMs: number): void => {
        const t = timeMs / 1000
        // An export or preview holds the renderer, or the workspace covers the stage: freeze without a time jump.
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
        // Negated from Godot's baseline, so a right drag moves the surface right.
        const rate = held === 'spin' ? 0 : -speed / 0.1 * planet.phaseRate
        // At rest it takes the link's value, so a paused planet and its link match.
        phase = rate === 0 && held === null && !gestures.coasting() ? linkPhase() : (phase + dt * rate + PHASE_WRAP) % PHASE_WRAP
        gestures.advance(dt)
        stageZoom.advance(dt)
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
            }
        } catch (error: unknown) {
            console.error('The live view failed to draw; the next frame tries again.', error)
        }
        showShaderNote(liveView.failed())
        syncBuildNote()
        warmWhenIdle(timeMs)
    }

    // Stills render on the live clock, so this is a still's phase too.
    const linkPhase = (): number => Math.round(phase * 1e4) / 1e4 % PHASE_WRAP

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

    // A live backdrop change outranks the one a composer session or link left behind.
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
    let lockedAsh: AshSettings | null = null
    const scaleInput = $<HTMLInputElement>('scale')
    const detailInput = $<HTMLInputElement>('detail')
    const coverInput = $<HTMLInputElement>('cover')
    const ringRollInput = $<HTMLInputElement>('ring-roll')
    const ringPitchInput = $<HTMLInputElement>('ring-pitch')
    const poseInputs = { roll: $<HTMLInputElement>('roll'), pitch: $<HTMLInputElement>('pitch'), yaw: $<HTMLInputElement>('yaw') }
    // Editor-only: once the user flips Atmosphere, rerolls keep their choice until a type change or link load.
    let atmosphereHeld = false
    // Preserves a locked Atmosphere choice across ineligible types.
    let lockedAtmosphere: boolean | null = null
    // Editor-only, like the light cards': each holds its card's values through rerolls and type changes.
    const poseLock = createSectionLock($('sec-pose'), () => { syncPose() })
    const terrainLock = createSectionLock($('sec-terrain'), (locked) => {
        const type = planetId(planet)
        lockedAtmosphere = locked ? (canHaveAtmosphere(type) ? atmosphereActive(type, knobs) : null) : null
        lockedAsh = locked && type === 'lavaWorld' ? effectiveAsh() : null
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
    /* The palette section and the layer swatches lock with whichever card holds the type's colors. */
    const syncPaletteLock = (): void => {
        const type = planetId(planet)
        $('sec-palette').querySelector<HTMLElement>('[data-part="lock"]')!.hidden = !PALETTE_LOCKS.includes(type)
        paletteLock.set(colorsLocked(type))
        layerList.showColors()
    }
    const coverReset = $<HTMLButtonElement>('cover-reset')
    const coverState = $('cover-state')
    const coverTip = $('cover-tip')
    const caToggle = $<HTMLInputElement>('ca-toggle')
    const onEdit: OnEdit = (finished) => {
        followAtmosphere()
        followRing()
        pulsarControls.refresh()
        gasControls.refresh()
        if (finished) commitAddress()
        else scheduleAddress()
    }
    const picker = setupColorPicker($('color-picker'))
    const layerList = createLayerList({
        picker, planet: () => planet, onEdit,
        onVisibilityChange: stageZoom.syncMetrics,
        colorsLocked: () => colorsLocked(planetId(planet)),
        atmosphereShown: () => atmosphereActive(planetId(planet), knobs),
        setAshVisible: (visible) => editAsh({ hidden: !visible }),
    })
    const lightCards = createLightCards({
        picker, onEdit,
        lights: () => lights,
        setLights: (next) => { setLights(next) },
        onStage: onStageForKeys,
        quickPicks: () => activePalette().map((color) => color.toHex()),
        ditherOff: () => ditherInput.value === 'off',
    })

    // A rerolled ring can match the seed's exactly, so comparing them can't tell whose it is.
    const handPlaced = new WeakSet<RingSpec>()
    const newRing = (index: number): RingSpec => seededRing(seed, index, paletteHex(), planetId(planet))
    const ringCard = createRingCards({
        picker, onEdit,
        rings: () => knobs.rings ?? [],
        setRings: (rings, settled) => {
            for (const ring of rings) handPlaced.add(ring)
            const changed = rings.find((ring, i) => ring.on && (!knobs.rings?.[i]?.on || ring.style !== knobs.rings[i]?.style))?.style
            if (changed) pendingStyle = changed
            // Tilting a ring until it crosses another can start a build too.
            else if (!drawing || !rings.some((ring) => ring.on)) pendingStyle = rings.find((ring, i) => ring.on && ring !== knobs.rings?.[i])?.style
            const first = rings[0]
            const flat = !knobs.rings?.length && first?.equatorial && Math.abs(knobs.tip) < 8 && !poseLock.locked() && planet.solid === undefined
            setKnobs({ rings: rings.length ? rings : undefined, ...(flat && { tip: first.pitch }) }, settled, syncBody)
            if (flat) syncPose()
        },
        pixels: () => planet.pixels.value,
        limit: BROWSER_STILL_LIMIT,
        hosts: () => planet.ring !== undefined,
        tip: () => knobs.tip,
        setTip: (tip, settled) => {
            // The tip belongs to the Pose card.
            if (poseLock.locked()) return ringCard.sync()
            const [low, high] = tipLimits(planetId(planet))
            setKnobs({ tip: Math.min(high, Math.max(low, tip)) }, settled)
            syncPose()
            onEdit(settled)
        },
        planetSpeed: () => speed,
        isSeeded: (ring) => seededRingMatches.has(ring) || ring.colors.join() === seededRingColors(ringBasis.seed, ringBasis.palette).join(),
        newRing,
        seededColors: () => seededRingColors(seed, paletteHex()),
        // A Seeded ring catches up on the palette it missed while locked.
        onLock: (locked) => { if (!locked && followRing()) commitAddress() },
    })
    const paletteHex = (): string[] => planet.palette.colors().map((color) => color.toHex())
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
            const body: PlanetValues = PLANETS[type]
            const toSeed = seedFor(type)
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
        const styles: StyleId[] = knobs.rings?.length ? ['braid', 'ice', 'bands', 'dust', 'classic'] : [newRing(0).style]
        for (const style of styles) {
            const mesh = planet.ring.warmMesh(style)
            if (mesh && warmOne(mesh, true)) break
        }
    }
    const layersOf = (type: PlanetTypeId): PlanetValues['layers'] => PLANETS[type].layers
    const surfaceCount = (type: PlanetTypeId): number =>
        layersOf(type).reduce((sum, { colors, darkColors }) => sum + colors.length + (darkColors?.length ?? 0), 0)
    const activePalette = (): Color[] => {
        const type = planetId(planet)
        return atmosphereActive(type, knobs) ? planet.palette.colors() : planet.palette.colors().slice(0, surfaceCount(type))
    }
    const surfaceHex = (): string[] => planet.palette.colors().slice(0, surfaceCount(planetId(planet))).map((color) => color.toHex())
    const rimHex = (): string[] => planet.palette.colors().slice(surfaceCount(planetId(planet))).map((color) => color.toHex())
    const atmosphereKnob = (type: PlanetTypeId, on: boolean): boolean | undefined =>
        canHaveAtmosphere(type) && on !== defaultAtmosphere(type) ? on : undefined
    // The type, surface palette, and auto-generated rim the atmosphere last matched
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
    /* Atmosphere colors that matched the palette take the new palette's. Returns whether they changed. */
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
    // The seed and palette a Seeded ring last matched, since a palette change ends the match
    let ringBasis = { seed, palette: [] as string[] }
    let seededRingMatches = new WeakSet<RingSpec>()
    const followRing = (): boolean => {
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
        // The button disables itself at the limit, which would drop keyboard focus.
        if ($<HTMLButtonElement>('light-add').disabled) $('light-rows').lastElementChild?.querySelector<HTMLElement>('[data-part="toggle"]')?.focus()
    })

    // The Scale slider runs in hundredths of a doubling, so equal travel is an equal ratio.
    const scaleFromSlider = (): number => {
        const [minimum, maximum] = KNOB_LIMITS.scale
        return Math.min(maximum, Math.max(minimum, hundredths(2 ** (Number(scaleInput.value) / 100))))
    }

    const syncKnobReadouts = (): void => {
        const { scale, detail, ringRoll, ringPitch } = knobs
        showReadout(scaleInput, `${scale.toFixed(2)}×`)
        showReadout(detailInput, signed(detail))
        showReadout(ringRollInput, `${ringRoll}°`)
        showReadout(ringPitchInput, `${ringPitch}°`)
        const cover = planet.cover()
        const pinned = knobs.cover !== null && cover !== null
        showReadout(coverInput, cover === null ? '–' : cover.toFixed(2))
        coverState.hidden = cover === null
        coverState.textContent = pinned ? 'Pinned' : 'Seeded'
        coverState.classList.toggle('ui-pill--spark', pinned)
        coverState.classList.toggle('ui-pill--ok', !pinned)
        coverReset.disabled = !pinned
        coverInput.parentElement?.toggleAttribute('data-seeded', !pinned)
        refreshSlider(coverInput)
        const ash = effectiveAsh()
        for (const [key, input] of ashInputs) {
            showReadout(input, key === 'count' ? String(ash[key]) : ash[key].toFixed(2))
        }
    }

    /* The Asteroid shows its rock trio, every other type the planet trio; both read the same pose. */
    const syncPose = (): void => {
        const solid = planet.solid !== undefined
        for (const field of document.querySelectorAll<HTMLElement>('#sec-pose [data-pose]')) field.hidden = (field.dataset['pose'] === 'rock') !== solid
        const [low, high] = tipLimits(planetId(planet))
        tipInput.min = String(low)
        tipInput.max = String(high)
        setAvailable(tipInput, $('tip-hint'), low !== high)
        const shown = solid
            ? [[poseInputs.roll, tilt], [poseInputs.pitch, knobs.tip], [poseInputs.yaw, knobs.pivot]] as const
            : [[tiltInput, tilt], [tipInput, knobs.tip], [pivotInput, knobs.pivot]] as const
        for (const [input, value] of shown) {
            moveSlider(input, value)
            showReadout(input, `${value}°`)
        }
        poseLock.apply()
    }

    // A drag skips this so its thumb never snaps under the pointer.
    const syncKnobs = (): void => {
        const { layers } = planet.metadata
        const type = planetId(planet)
        const cover = planet.cover()
        const solid = planet.solid !== undefined
        const hasAtmo = canHaveAtmosphere(type)
        atmosphereInput.checked = atmosphereActive(type, knobs)
        setAvailable(atmosphereInput, $('atmosphere-hint'), hasAtmo)
        atmosphereTip.dataset['tip'] = hasAtmo ? 'atmosphere' : 'atmosphereUnavailable'
        const hasAsh = type === 'lavaWorld'
        const ash = effectiveAsh()
        ashInput.checked = hasAsh && ash.on
        setAvailable(ashInput, $('ash-hint'), hasAsh)
        $('ash-tip').dataset['tip'] = hasAsh ? 'ash' : 'ashUnavailable'
        $('ash-sliders').hidden = !ashInput.checked
        for (const [key, input] of ashInputs) moveSlider(input, ash[key])
        moveSlider(scaleInput, 100 * Math.log2(knobs.scale))
        moveSlider(detailInput, knobs.detail)
        if (cover !== null) moveSlider(coverInput, cover)
        moveSlider(ringRollInput, knobs.ringRoll)
        moveSlider(ringPitchInput, knobs.ringPitch)
        setAvailable(scaleInput, $('scale-hint'), solid || layers.some(({ size }) => size !== undefined))
        setAvailable(detailInput, $('detail-hint'), solid || layers.some(({ octaves }) => octaves !== undefined))
        setAvailable(coverInput, $('cover-hint'), cover !== null)
        pulsarControls.sync(planet.metadata === PLANETS.pulsar)
        gasControls.sync(planet.metadata === PLANETS.gasGiant1)
        coverTip.dataset['tip'] = `cover-${type}`
        $('sec-ring').hidden = !planet.hasRing
        ringCard.sync()
        syncPaletteLock()
        for (const lock of [terrainLock, motionLock]) lock.apply()
        syncPose()
        showRotation()
        syncKnobReadouts()
    }

    const setKnobs = (change: Partial<PlanetKnobs>, settled = true, refresh = stageZoom.syncMetrics): void => {
        knobs = { ...knobs, ...change }
        planet.setKnobs(knobs, settled)
        syncKnobReadouts()
        refresh()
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
    // A locked card keeps its type's colors while another type is up.
    const heldColors: Partial<Record<PlanetTypeId, Color[]>> = {}
    // The palette lock is per type, since it holds colors only a few types' seeds pick
    const paletteLocked = new Set<PlanetTypeId>()
    const colorsLocked = (type: PlanetTypeId): boolean =>
        (type === 'gasGiant1' && gasControls.locked('gas')) || (type === 'pulsar' && pulsarControls.locked()) || paletteLocked.has(type)
    // Locked, a pose keeps its values, brought into the new type's Tip range
    const tipFor = (type: PlanetTypeId, tip: number): number => {
        const [low, high] = tipLimits(type)
        if (type === 'asteroid') return ((tip % 360) + 360) % 360
        const signed = tip > 180 ? tip - 360 : tip
        return Math.min(high, Math.max(low, signed))
    }

    /* True with no rings at all, too */
    const wearsSeededRings = (from = seed, palette = paletteHex()): boolean => {
        const worn = knobs.rings ?? []
        const standing = worn.length ? seededRings(planetId(planet), from, palette) : []
        return worn.length === standing.length
            && worn.every((ring, index) => !handPlaced.has(ring) && sameRing(ring, standing[index]!, { tip: knobs.tip }))
    }

    /* The values at `toSeed` for every unlocked card of `type`, given the palette it will wear. Lights never change. */
    const rollKnobs = (type: PlanetTypeId, palette: readonly string[], rings: 'keep' | 'seeded' = 'keep', previousSeed = seed, previousPalette = paletteHex(), toSeed = seed): { change: Partial<PlanetKnobs>, tilt: number | null, speed: number | null } => {
        const change: { -readonly [K in keyof PlanetKnobs]?: PlanetKnobs[K] } = {}
        if (type === 'gasGiant1') change.gas = keepLocked(seededGiant(toSeed).gas, knobs.gas, gasControls.locked)
        if (type === 'pulsar' && (!pulsarControls.locked() || !knobs.pulsar)) change.pulsar = seededPulsar(toSeed)
        const worn = knobs.rings ?? []
        const reroll = (ring: RingSpec, index: number): RingSpec => {
            if (ringCard.locked(index)) return ring
            const rolled = {
                ...seededRing(toSeed, index, palette, type, ring),
                // Rerolled places could overlap the set's other rings.
                ...(worn.length > 1 && { distance: ring.distance, width: ring.width }),
            }
            handPlaced.add(rolled)
            return rolled
        }
        const next = !worn.some((_, index) => ringCard.locked(index)) && (rings === 'seeded' || wearsSeededRings(previousSeed, previousPalette)) ? seededRings(type, toSeed, palette)
            : rings === 'seeded' ? worn : worn.map(reroll)
        change.rings = next.length ? next : undefined
        const rolled = seededBody(type, toSeed, next.some((ring) => ring.equatorial))
        let rolledTilt: number | null = null
        if (poseLock.locked()) change.tip = tipFor(type, knobs.tip)
        else {
            rolledTilt = rolled.tilt
            change.tip = rolled.tip
            change.pivot = rolled.pivot
        }
        if (!terrainLock.locked()) {
            change.scale = rolled.scale
            change.detail = rolled.detail
            if (!atmosphereHeld) change.atmosphere = atmosphereKnob(type, rolled.atmosphere)
        }
        change.ash = type === 'lavaWorld' ? ashOverrides(lockedAsh ?? heldAsh, rolled.ash) : undefined
        return { change, tilt: rolledTilt, speed: motionLock.locked() || stillMotion.matches ? null : rolled.speed }
    }

    const lockedAtmosphereFor = (type: PlanetTypeId, toSeed: number): Partial<PlanetKnobs> => {
        if (!terrainLock.locked()) return {}
        if (!canHaveAtmosphere(type)) return { atmosphere: undefined }
        const lockedOn = lockedAtmosphere ?? seededBody(type, toSeed).atmosphere
        return { atmosphere: atmosphereKnob(type, lockedOn) }
    }

    /* The outgoing type's opening seed becomes the new type's; any other seed stays. */
    const seedFor = (type: PlanetTypeId): number => seed === openingSeed(planetId(planet)) ? openingSeed(type) : seed
    const rollDestination = (type: PlanetTypeId, toSeed: number) => {
        const held = colorsLocked(type) ? heldColors[type] : undefined
        const palette = held?.map((color) => color.toHex()) ?? defaultColors(type, toSeed).map((color) => `#${color.toString(16).padStart(6, '0')}`)
        return { ...rollKnobs(type, palette, 'keep', seed, paletteHex(), toSeed), held }
    }

    typeSelect.addEventListener('change', () => {
        const outgoing = planet
        const leaving = planetId(outgoing)
        const type = (Object.keys(PLANETS) as PlanetTypeId[]).find((id) => PLANETS[id].name === typeSelect.value)!
        if (colorsLocked(leaving)) heldColors[leaving] = outgoing.palette.colors()
        atmosphereHeld = false
        heldAsh = {}
        const toSeed = seedFor(type)
        if (terrainLock.locked() && type === 'lavaWorld') lockedAsh ??= seededAsh(type, toSeed)
        // A pinned cover belongs to the type it was set on, like the palette, unless the Terrain card is locked.
        knobs = { ...knobs, cover: terrainLock.locked() ? knobs.cover ?? outgoing.cover() : null }
        paletteLock.set(paletteLocked.has(type))
        const { change, tilt: rolledTilt, speed: rolledSpeed, held } = rollDestination(type, toSeed)
        const lockedAtmo = lockedAtmosphereFor(type, toSeed)
        if (terrainLock.locked() && canHaveAtmosphere(type)) {
            lockedAtmosphere ??= seededBody(type, toSeed).atmosphere
        }
        if (toSeed !== seed) moveSeed(toSeed)
        knobs = { ...knobs, ...change, ...lockedAtmo }
        if (rolledTilt !== null) tilt = rolledTilt
        gestures.cancel()
        pendingStyle = undefined
        planet = cache.take(typeSelect.value, seed, knobs)
        if (held) planet.palette.setColors(held)
        syncAtmoBasis()
        planet.pixels.value = Number(pixelsNumber.value)
        planet.rotation.value = tiltRadians(tilt)
        ringCard.clearCustom()
        if (rolledSpeed !== null) moveSpeed(rolledSpeed)
        const leavingLight = standingLights?.[0]?.position
        standingLights = planet.lights?.get() ?? null
        const spot = standingLights?.[0]?.position
        // Only a light still at the old type's standing spot follows to the new one; a placed light stays put.
        const standing = (light: EditorLight): boolean => !!leavingLight && light.position[0] === leavingLight[0] && light.position[1] === leavingLight[1]
        if (spot) lights = lights.map((light, index) => index === 0 && !light.locked && standing(light) ? { ...light, position: spot } : light)
        planet.lights?.set(lights)
        liveView.show(planet)
        sharedPhase = linkPhase()
        refitScene()
        syncPlanetControls()
        dropPlainScene()
    })
    // The frame a composer session left fitted the old planet.
    const refitScene = (): void => {
        if (!loadedScene) return
        const { zoomPicked: _zoomPicked, ...settings } = loadedScene.export
        loadedScene = { ...loadedScene, canvas: autoCanvas(planetId(planet), planet.pixels.value, knobs), body: { ...loadedScene.body, center: [0.5, 0.5] }, export: settings }
    }

    /* The seed and its stars, without touching the planet */
    const moveSeed = (next: number): void => {
        seed = next
        backgroundSeed = seed
        background.reseed(backgroundSeed)
        followLiveBackdrop(false)
        showSeed()
    }
    const reseed = (next: number): void => {
        picker.close()
        // The old body's throw must not carry into the new one.
        gestures.cancel()
        planet.reseed(next)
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
        atmosphereActive(planetId(planet), knobs),
    ])
    /* A new seed for the whole body: presets and looks call reseed alone, since they bring their own values. */
    const rollSeed = (next: number): void => {
        const type = planetId(planet)
        const framed = framing()
        const wasAtmo = atmosphereActive(type, knobs)
        const ashVisibility = planet.ashLayer()?.visible
        const held = colorsLocked(type) ? planet.palette.colors() : null
        const keepAtmo = !held && type === 'gasGiant1' && !rimFollows(type)
            ? planet.palette.colors().slice(surfaceCount(type))
            : null
        // A locked Terrain card keeps the cover the old seed gave.
        if (terrainLock.locked() && knobs.cover === null) setKnobs({ cover: planet.cover() })
        ringCard.clearCustom()
        const previousSeed = seed
        const previousPalette = paletteHex()
        reseed(next)
        if (held) planet.palette.setColors(held)
        else if (type === 'gasGiant1' || type === 'pulsar') {
            const defaults = planet.palette.defaults()
            planet.palette.setColors(keepAtmo ? [...defaults.slice(0, surfaceCount(type)), ...keepAtmo] : defaults)
        }
        if (!colorsLocked(type)) syncAtmoBasis()
        const { change, tilt: rolledTilt, speed: rolledSpeed } = rollKnobs(type, paletteHex(), 'keep', previousSeed, previousPalette)
        if (rolledTilt !== null) moveTilt(rolledTilt)
        setKnobs(change)
        if (rolledSpeed !== null) moveSpeed(rolledSpeed)
        if (atmosphereActive(type, knobs) !== wasAtmo || planet.ashLayer()?.visible !== ashVisibility) layerList.rebuild()
        else layerList.showColors()
        if (framing() !== framed) refitScene()
        syncKnobs()
        syncBody()
    }
    $('seed-reroll').addEventListener('click', () => { rollSeed(Math.floor(Math.random() * 1_000_000)) })
    seedInput.addEventListener('change', () => {
        // Clearing the field is the first step of typing a new seed, not seed 0.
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
    /* ↺ is counterclockwise seen from the north pole (or a disk's facing side): Earth's way. Every type turns
       clockwise as its phase rises, which a negative value does. */
    const showRotation = (): void => {
        const turning = speed < 0 ? 'clockwise' : 'counterclockwise'
        const amount = Math.abs(speed).toFixed(2)
        $('rotation-speed-value').textContent = speed === 0 ? '0' : `${speed < 0 ? '↻' : '↺'} ${amount}`
        speedInput.setAttribute('aria-valuetext', speed === 0 ? '0, still' : `${amount}, ${turning}`)
    }
    const syncSpeed = (): void => {
        speed = Number(speedInput.value)
        showRotation()
        ringCard.sync()
    }
    const moveSpeed = (next: number): void => {
        moveSlider(speedInput, next)
        syncSpeed()
    }
    speedInput.addEventListener('input', () => {
        syncSpeed()
        if (speed === 0) sharedPhase = linkPhase()
    })

    const syncTilt = (): void => {
        planet.rotation.value = tiltRadians(tilt)
    }
    const tiltFrom = (input: HTMLInputElement): void => {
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
        layerList.rebuild()
        if (framing() !== framed) refitScene()
        syncBody()
        onEdit(true)
    })

    const editAsh = (change: Partial<AshSettings>): void => {
        if (planetId(planet) !== 'lavaWorld') return
        heldAsh = { ...heldAsh, ...change }
        if (lockedAsh) lockedAsh = { ...lockedAsh, ...change }
        setKnobs({ ash: ashOverrides({ ...effectiveAsh(), ...change }, seededAsh('lavaWorld', seed)) })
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

    scaleInput.addEventListener('input', () => { setKnobs({ scale: scaleFromSlider() }, false) })
    detailInput.addEventListener('input', () => { setKnobs({ detail: Number(detailInput.value) }, false) })
    // The slider is finer than a hundredth, so a native single key press changes nothing.
    scaleInput.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key]
        if (!step) return
        event.preventDefault()
        const [minimum, maximum] = KNOB_LIMITS.scale
        setKnobs({ scale: Math.min(maximum, Math.max(minimum, hundredths(knobs.scale + step / 100))) })
        syncKnobs()
        commitAddress()
    })
    for (const input of [scaleInput, detailInput]) {
        // A drag that ends where it began fires no change event, so pointerup settles it too.
        for (const type of ['change', 'pointerup']) input.addEventListener(type, () => { setKnobs({}) })
    }
    coverInput.addEventListener('input', () => { setKnobs({ cover: Number(coverInput.value) }) })
    ringRollInput.addEventListener('input', () => { setKnobs({ ringRoll: Number(ringRollInput.value) }) })
    ringPitchInput.addEventListener('input', () => { setKnobs({ ringPitch: Number(ringPitchInput.value) }) })
    poseInputs.roll.addEventListener('input', () => { tiltFrom(poseInputs.roll) })
    for (const [input, key] of [[poseInputs.pitch, 'tip'], [poseInputs.yaw, 'pivot'], [pivotInput, 'pivot']] as const) {
        input.addEventListener('input', () => {
            gestures.stopSpin()
            setKnobs({ [key]: Number(input.value) })
            syncPose()
        })
    }
    tipInput.addEventListener('input', () => {
        gestures.stopSpin()
        setKnobs({ tip: Number(tipInput.value) }, false)
        syncPose()
        ringCard.sync()
    })
    for (const type of ['change', 'pointerup']) tipInput.addEventListener(type, () => { setKnobs({}) })
    coverReset.addEventListener('click', () => {
        setKnobs({ cover: null })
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
    const pulsarControls = setupPulsarControls({
        knobs: () => knobs.pulsar ?? DEFAULT_PULSAR,
        setKnobs: (pulsar, settled) => {
            setKnobs({ pulsar }, settled)
            onEdit(settled)
        },
        palette: () => planet.palette,
        seed: () => seed,
        applyLook: ({ seed: lookSeed, knobs: pulsar, colors, tip, roll }) => {
            reseed(lookSeed)
            setKnobs({ pulsar, ...(!poseLock.locked() && { tip }) })
            if (!poseLock.locked()) moveTilt(roll)
            syncPose()
            recolor(() => { planet.palette.setColors(colors.map((hex) => Color.fromHex(hex))) })()
        },
        recolor: (colors) => { recolor(() => { planet.palette.setColors(colors) })() },
        onLock: () => { syncPaletteLock() },
    })
    const gasControls = setupGasControls({
        knobs: () => knobs,
        setGas: (gas, settled) => {
            setKnobs({ gas }, settled)
            // A locked ring follows the tip.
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
            gestures.cancel()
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
        // The seed's outer rings were placed around its first one.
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
        // A locked light stays where it is; the preset fills the other places.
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
        planet.palette.randomize()
        resetAtmoBasis()
    }))
    $('palette-reset').addEventListener('click', recolor(() => {
        planet.palette.reset()
        resetAtmoBasis()
    }))
    const paletteDialog = setupPaletteDialog({
        read: activePalette,
        apply: (colors) => {
            recolor(() => {
                const current = planet.palette.colors()
                planet.palette.setColors(colors.length < current.length ? [...colors, ...current.slice(colors.length)] : colors)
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
    const autoCanvas = (type: PlanetTypeId, pixels: number, frameKnobs?: PlanetKnobs): SceneRecipeV3['canvas'] =>
        openingCanvas(type, pixels, liveExportCanvasSize(), frameKnobs)
    const frameZoom = (canvasSize: SceneRecipeV3['canvas']): ExportScale => loadedScene?.export.zoomPicked
        ? loadedScene.export.scale
        : openingZoom(planetId(planet), planet.pixels.value, canvasSize, knobs)
    const makeCurrentRecipe = (): SceneRecipeV3 => {
        // Behind a closed workspace the composer still holds an older scene.
        const source = isComposing() ? composer?.recipe() ?? null : null
        const frame = source ?? loadedScene
        const canvasSize = frame?.canvas ?? autoCanvas(planetId(planet), planet.pixels.value, knobs)
        const recipe: SceneRecipeV3 = {
            schema: 'pixelplanetsplus-scene@3',
            celestialType: planetId(planet),
            canvas: canvasSize,
            body: withLights({
                center: frame?.body.center ?? [0.5, 0.5],
                phase: source?.body.phase ?? sharedPhase,
                rotation: tilt,
                light: null,
            }, source ? lightsOf(source) : planet.lights ? lights.map(({ id: _id, locked: _locked, ...light }) => light) : null),
            seed,
            pixels: planet.pixels.value,
            palette: [planet.palette.colors().map((color) => color.toHex())],
            layers: planet.metadata.layers.map((layer, index) => ({ id: layer.node, visible: planet.group.children[index]?.visible ?? true })),
            dither: true,
            knobs: knobsFor(planetId(planet), knobs),
            ...(planet.lights && !isDefaultLook(look) && { look }),
            backdrop: frame?.backdrop ?? liveBackdropRecipe(background.mode, backgroundSeed, 0),
            // A loaded scene keeps the turn it was framed with; otherwise Forward follows the live Rotation, ↻ at 0
            export: source?.export ?? {
                ...(loadedScene ?? START_WORLD.recipe).export, scale: frameZoom(canvasSize),
                ...(!loadedScene && speed > 0 && { counterclockwise: true as const }),
            },
            effects: frame?.effects ?? [],
        }
        // The composer's Dither choice starts at the live one but may differ for the export alone.
        return withDither(recipe, frame ? ditherModeOf(frame) : ditherInput.value as DitherMode)
    }
    const currentPayload = (): string => {
        const recipe = makeCurrentRecipe()
        const aberration = caToggle.checked
        return encodeShare(loadedScene ? { framed: true, speed, aberration, livePhase: linkPhase(), liveDither: ditherInput.value as DitherMode, recipe }
            : { framed: false, speed, aberration, recipe: { ...recipe, body: { ...recipe.body, phase: linkPhase() } } })
    }
    const packed = (): string | null => {
        try {
            return currentPayload()
        } catch (error: unknown) {
            console.error('This planet does not fit in a link.', error)
            return null
        }
    }
    const startPayload = encodeShare(START_WORLD)
    // What the address shows, so a planet nobody has touched keeps the address it was opened with.
    let addressPayload: string | null = null
    let addressTimer = 0
    let addressHeld = false
    // Only the latest address counts, however long an earlier code takes to look up.
    let openTicket = 0
    // The last address the page wrote or followed, since one step through history can fire popstate and hashchange.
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
    // An edit made while a code is looked up keeps its planet; a spin that changes no link does not count.
    const keepEdits = (): void => {
        if (!lookingUp || addressHeld || packed() === addressPayload) return
        endLookup()
    }
    // Typed text changes the link only on commit, so a draft (blank or a lone sign included) keeps its planet too.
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
    // A frame the live view would give anyway needs no longer link; livePhase is the phase the composer didn't choose.
    const customFrame = (recipe: SceneRecipeV3, livePhase: number): boolean => {
        const { canvas: size, body, backdrop: { base, stars }, export: settings, effects } = recipe
        const live = autoCanvas(recipe.celestialType, recipe.pixels, recipe.knobs)
        const aberration = chromaticAberrationSetting(effects)
        return size.width !== live.width || size.height !== live.height
            || body.center.some((value) => value !== 0.5)
            || body.phase !== livePhase
            || base.kind === 'solid' || (base.kind === 'gradient' && base.phase !== 0)
            || (stars !== null && (stars.density !== 1 || stars.brightness !== 1 || stars.starScale !== 1 || stars.specialStarMix !== 0.5))
            || settings.zoomPicked === true || settings.scale !== openingZoom(recipe.celestialType, recipe.pixels, size, recipe.knobs)
            || (Object.keys(settings) as (keyof typeof settings)[]).some((key) => key !== 'scale' && key !== 'zoomPicked' && settings[key] !== START_WORLD.recipe.export[key])
            || (aberration !== null && aberration !== caToggle.checked) || ditherModeOf(recipe) !== ditherInput.value
    }
    // Paused, any phase but the stage's is a choice; a spinning stage has none to compare, so the caller names one.
    const plainPhase = (spinning: number): number => speed === 0 ? linkPhase() : spinning
    const dropPlainScene = (): void => {
        if (!loadedScene || isComposing()) return
        const recipe = makeCurrentRecipe()
        if (!customFrame(recipe, plainPhase(recipe.body.phase))) loadedScene = null
    }
    // Composer edits write through to the live lights, phase, and backdrop, so the latest edit on either side wins.
    const adoptComposerRecipe = (recipe: SceneRecipeV3): void => {
        // Opening and closing the composer, or undoing every edit in it, leaves the link as it was.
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
            // The stage keeps its pointer capture behind the composer, so a held drag would keep moving the live planet.
            endTurn()
            clearSafariGesture()
            stageZoom.pause()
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
            // A new format opens a new session, so edits made in the last one reach the link first.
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

    const liveControls = [typeSelect, pixelsInput, pixelsNumber, speedInput, tiltInput, tipInput, pivotInput, scaleInput, detailInput, coverInput, ringRollInput, ringPitchInput, ...Object.values(poseInputs), ditherInput, caToggle, ...Object.values(lookInputs), ...ashInputs.map(([, input]) => input), backgroundSelect, seedInput]
    for (const control of liveControls) {
        control.addEventListener('input', () => { onEdit(false) })
        control.addEventListener('change', () => { onEdit(true) })
    }
    for (const button of [$('seed-reroll'), coverReset]) button.addEventListener('click', () => { onEdit(true) })
    addressPayload = packed()

    const openWorld = (next: SharedWorld): void => {
        const hadFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        // Closing the composer commits its edits, which belong to the last address.
        addressHeld = true
        picker.close()
        paletteDialog.close()
        if (tabs.current === 'export') tabs.select(tabBeforeExport)
        addressHeld = false
        gestures.cancel()
        atmosphereHeld = false
        lockedAtmosphere = null
        heldAsh = {}
        lockedAsh = null
        // A link brings its own values, as it does for lights.
        gasControls.unlock()
        pulsarControls.unlock()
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
        // The last address's unwritten edits and flicks must not land on this one.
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
    // The page only replaces its history entry, so a new address is a pasted link or a history step.
    // popstate fires first and always counts, since two entries can share an address.
    const followAddress = (event?: Event): void => {
        if (event?.type === 'hashchange' && location.href === seenAddress) return
        seenAddress = location.href
        void follow(openAddress())
    }
    window.addEventListener('hashchange', followAddress)
    window.addEventListener('popstate', followAddress)
    // Nothing heard a link pasted while the renderer started.
    if (location.href !== openingAddress) followAddress()
    else if (!onTime) void follow(opening)
    return { payload: currentPayload, settled }
}

/* Only a panel under the stage has somewhere to tuck. */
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

// Tabs switch while the planet is still starting, and init takes over what else they do.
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
// A link to the panel would put #control-panel in the address, where a shared planet goes.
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
    // The placeholder is gone once the canvas mounts; never let this handler throw!
    const placeholder = document.getElementById('stage-placeholder')
    if (placeholder) {
        placeholder.hidden = false
        placeholder.textContent = 'renderer failed to start, check the console'
    }
    console.error(err)
})
