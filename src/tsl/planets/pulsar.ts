import {
    Group, FloatType, LinearSRGBColorSpace, NearestFilter, PerspectiveCamera, RenderTarget, type Camera, type Mesh, type Object3D, type Scene,
    type WebGPURenderer,
} from 'three/webgpu'
import { bodyFrameCells } from '../../export/layout'
import { buildFailed } from '../../gpu'
import { Color } from '../../palette'
import { DEFAULT_KNOBS, type LayerTuning, type PlanetKnobs } from '../knobs'
import { createBeamLayer, createPulsarLayer, createPulsarUniforms, writePulsar } from '../pulsar/body'
import { MOST_ARCS, MOST_LINES, buildArcs, buildField } from '../pulsar/field'
import { CALM_LOOP, LIVE_LOOP, calmed, liveExposure, loopExposure, loopOf, type Exposure } from '../pulsar/motion'
import { DEFAULT_PULSAR, pulsarReach, seededColors, type PulsarSpec } from '../pulsar/spec'
import { createStrokes } from '../pulsar/strokes'
import type { FrameTiming } from '../registry'
import { PLANETS } from '../values'

export const pulsarMetadata = PLANETS.pulsar

// Times a spark runs its stroke in one loop
const SPARK_RUNS = 3
// The body's quad, in body widths
const BODY_SCALE = 2
// Texels a side: the live view's cap, 128 MiB of bake at full size. Export preflight counts it from the metadata.
const BAKE_LIMIT = pulsarMetadata.beamBake.largestSide

const TUNING: LayerTuning = { layers: pulsarMetadata.layers, setSeed: () => false, set: () => false }

// Each change of the system's reduced-motion setting, so a paused live view redraws
let calmChanges = 0
let reducedMotion: MediaQueryList | null | undefined
const calm = (): boolean => {
    if (reducedMotion === undefined) {
        reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
        reducedMotion?.addEventListener('change', () => { calmChanges += 1 })
    }
    return reducedMotion?.matches ?? false
}
type Clock = { live: true, seconds: number } | { live: false, phase: number }

export const createPulsar = (rootSeed: number, hold: (mesh: Mesh, build: Promise<void>) => void, bakeLimit = BAKE_LIMIT) => {
    const u = createPulsarUniforms()
    // Radians, negated like every tilt uniform (tiltRadians in export/layout.ts)
    const rotation = { value: 0 }
    const uniforms = { pixels: u.pixels, rotation, ditherMode: u.ditherMode, tuning: TUNING, colors: u.colors }
    const targets = [0, 1].map(() => {
        const target = new RenderTarget(1, 1, {
            type: FloatType, depthBuffer: false, stencilBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
        })
        target.texture.colorSpace = LinearSRGBColorSpace
        return target
    })
    const body = createPulsarLayer(u)
    body.scale.setScalar(BODY_SCALE)
    u.bodyScale.value = BODY_SCALE
    const beams = [createBeamLayer(u, 1, targets[0]!.texture), createBeamLayer(u, -1, targets[1]!.texture)]
    const lines = createStrokes(u, MOST_LINES, false)
    const arcs = createStrokes(u, MOST_ARCS, true)
    lines.meshes.forEach((mesh) => { mesh.renderOrder = 1 })
    arcs.meshes.forEach((mesh) => { mesh.renderOrder = 2 })
    const layer = new Group().add(body, ...beams.map(({ live }) => live), ...lines.meshes, ...arcs.meshes, ...beams.map(({ bake }) => bake))

    let seed = rootSeed
    let knobs = DEFAULT_PULSAR
    let planetKnobs = DEFAULT_KNOBS
    let clock: Clock = { live: true, seconds: 0 }
    let built = ''
    let baked = ''
    let bakedBy: WebGPURenderer | null = null
    // Per renderer: whether the bake's pipelines are built, so the live view never waits on them
    const bakeBuilds = new WeakMap<WebGPURenderer, 'building' | 'ready' | 'failed'>()

    // Base quads: twice the farthest the beams reach
    const extent = (): number => 2 * pulsarReach(knobs)
    const shown = (): PulsarSpec => {
        const posed = { ...knobs, tip: planetKnobs.tip, roll: Math.round(-rotation.value * 180 / Math.PI * 1e6) / 1e6 + 0, pivot: planetKnobs.pivot }
        return clock.live && calm() ? calmed(posed) : posed
    }
    const hertz = (): number => shown().spin
    const fraction = (value: number): number => value - Math.floor(value)

    /* The picture's exposure and where the field stands in its loop, 0–1. A still at phase p is the live view at p seconds. */
    const moment = (timing: FrameTiming | undefined): { exposure: Exposure, phase: number } => {
        const spec = shown()
        if (clock.live || !timing) {
            const seconds = clock.live ? clock.seconds : clock.phase
            const loop = clock.live && calm() ? CALM_LOOP : loopOf(spec.spin, LIVE_LOOP).seconds
            return { exposure: liveExposure(spec, seconds), phase: fraction(seconds / loop) }
        }
        return { exposure: loopExposure(spec, clock.phase, timing.loopSeconds, timing.frameSeconds), phase: fraction(clock.phase) }
    }

    const floatTargets = (renderer: WebGPURenderer): boolean => {
        const { gl } = renderer.backend as unknown as { gl?: WebGL2RenderingContext }
        return !gl || gl.getExtension('EXT_color_buffer_float') !== null
    }

    const bake = (renderer: WebGPURenderer, camera: Camera, scene: Object3D, side: number): void => {
        const before = layer.children.map(({ visible }) => visible)
        const target = renderer.getRenderTarget()
        try {
            for (const child of layer.children) child.visible = false
            beams.forEach(({ bake: mesh }, i) => {
                targets[i]!.setSize(side, side)
                mesh.visible = true
                renderer.setRenderTarget(targets[i]!)
                renderer.setClearColor(0x000000, 0)
                renderer.render(scene, camera)
                mesh.visible = false
            })
        } finally {
            layer.children.forEach((child, i) => { child.visible = before[i]! })
            renderer.setRenderTarget(target)
        }
    }

    /* Builds the bake's pipelines in the background; true once they are ready. */
    const bakeReady = (renderer: WebGPURenderer, camera: Camera, scene: Object3D): boolean => {
        const state = bakeBuilds.get(renderer)
        if (state) return state === 'ready'
        bakeBuilds.set(renderer, 'building')
        const { depth } = renderer
        const target = renderer.getRenderTarget()
        try {
            renderer.setRenderTarget(targets[0]!)
            // Must match the target's depth, as in liveView.ts.
            renderer.depth = false
            const builds = beams.map(({ bake: mesh }) => {
                mesh.visible = true
                const build = renderer.compileAsync(mesh, camera, scene as Scene).then(() => buildFailed(renderer, mesh.material as object))
                mesh.visible = false
                return build
            })
            // Not Promise.all: the shared hold must outlast every beam's compile, even after one rejects.
            const done = Promise.allSettled(builds).then((results) => {
                bakeBuilds.set(renderer, results.every((result) => result.status === 'fulfilled' && !result.value) ? 'ready' : 'failed')
            })
            beams.forEach(({ bake: mesh }) => { hold(mesh, done) })
        } finally {
            renderer.depth = depth
            renderer.setRenderTarget(target)
        }
        return false
    }

    const prepareFrame = (
        renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, live?: boolean, windowCells?: number,
    ): void => {
        const pixels = u.pixels.value
        const fullCells = bodyFrameCells(pulsarMetadata, pixels, planetKnobs)
        const frame = fullCells / Math.max(1, pixels)
        u.frame.value = frame
        const cells = windowCells ?? fullCells
        const tiled = !live && camera instanceof PerspectiveCamera && camera.view?.enabled
        u.texelArt.value = cells / side
        u.ditherCropOffset.value = tiled ? 0 : Math.round((fullCells - cells) * (side / cells) / 2)
        const spec = shown()
        const { exposure, phase } = moment(timing)
        writePulsar(u, spec, seed, exposure, phase)
        const seeded = { ...spec, seed }
        const key = [seed, spec.style, spec.field, spec.size, spec.thickness, spec.twist, spec.star].join()
        if (key !== built) {
            buildField(seeded, lines)
            built = key
        }
        lines.run.value = phase * SPARK_RUNS % 1
        lines.tail.value = 1 / (0.08 + 0.14 * spec.field)
        buildArcs(seeded, phase, u.pulse.value, arcs)
        lines.show(exposure.samples, frame, true)
        arcs.show(exposure.samples, frame, true)

        let scene: Object3D = layer
        while (scene.parent) scene = scene.parent
        // Exports never wait on a build; their pipelines build inside render(), under the export's error scopes.
        const wanted = exposure.whole && (tiled ? fullCells : side) <= bakeLimit && layer.visible && floatTargets(renderer)
            && (!clock.live || bakeReady(renderer, camera, scene))
        u.beamsBaked.value = wanted ? 1 : 0
        if (!wanted) {
            if (bakedBy) for (const target of targets) target.setSize(1, 1)
            bakedBy = null
            return
        }
        const magnetic = u.magneticY.values.slice(0, exposure.samples + 1).flatMap(({ x, y, z }) => [x, y, z])
        const bakeKey = [
            side, cells, frame, pixels, u.ditherMode.value, u.samples.value, u.beamPoses.value, u.beamSteps.value, u.star.value, u.beamLength.value,
            u.beamFoot.value, u.beamSpread.value, u.flare.value, ...magnetic,
        ].join()
        // An export bake is judged only by its frame's error scopes, so it is never reused.
        if (bakeKey === baked && bakedBy === renderer && clock.live) return
        bake(renderer, camera, scene, side)
        baked = bakeKey
        bakedBy = renderer
    }

    return {
        uniforms,
        buildLayers: () => [layer],
        phaseRate: 1,
        dragPhase: (from: { x: number, y: number }, to: { x: number, y: number }): number => {
            const roll = shown().roll * Math.PI / 180
            const across = (to.x - from.x) * Math.cos(roll) - (to.y - from.y) * Math.sin(roll)
            return -across / extent() / hertz()
        },
        phasePerQuad: () => -1 / extent() / hertz(),
        phasePerTurn: () => 1 / hertz(),
        spinsRigid: true,
        revision: () => calmChanges,
        paletteForSeed: (next: number) => seededColors(next).map((hex) => Color.fromHex(hex)),
        onKnobs: (next: PlanetKnobs) => {
            planetKnobs = next
            knobs = next.pulsar ?? DEFAULT_PULSAR
        },
        prepareFrame,
        reseed: (_: unknown, next: number) => { seed = next },
        updateTime: (_: unknown, seconds: number) => { clock = { live: true, seconds } },
        setCustomTime: (_: unknown, phase: number) => { clock = { live: false, phase } },
        dispose: () => { for (const target of targets) target.dispose() },
    }
}
