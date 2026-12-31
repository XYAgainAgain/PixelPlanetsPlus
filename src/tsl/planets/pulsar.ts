import {
    Group, FloatType, LinearSRGBColorSpace, NearestFilter, PerspectiveCamera, RenderTarget, type Camera, type Mesh, type Object3D, type Scene,
    type WebGPURenderer,
} from 'three/webgpu'
import type { FlowOptions } from '../../shared/pulsar/entry.js'
import { bodyFrameCells } from '../../export/layout'
import { buildFailed } from '../../gpu'
import { Color } from '../../palette'
import { calm, calmChanges } from '../calm'
import { DEFAULT_KNOBS, type LayerTuning, type PlanetKnobs } from '../knobs'
import { createBeamLayer, createPulsarLayer, createPulsarUniforms, writePulsar } from '../pulsar/body'
import { MOST_ARCS, MOST_LINES, buildArcs, buildField } from '../pulsar/field'
import { CALM_LOOP, LIVE_LOOP, SHUTTER, calmed, liveExposure, loopExposure, loopOf, openFor, type Exposure } from '../pulsar/motion'
import { createFlow } from '../pulsar/flow'
import { DEFAULT_PULSAR, flares, hasFlow, pulsarReach, seededColors, sweepOf, type PulsarSpec } from '../pulsar/spec'
import { createStrokes } from '../pulsar/strokes'
import { createTrail } from '../pulsar/trail'
import type { FrameTiming } from '../registry'
import { PLANETS } from '../values'

export const pulsarMetadata = PLANETS.pulsar

const BODY_SCALE = 2
// Seconds; PHASE_WRAP in main.ts
const LIVE_WRAP = 1000
// Texels a side, the live view's cap; a bake takes 128 MiB there
const BAKE_LIMIT = pulsarMetadata.beamBake.largestSide

const TUNING: LayerTuning = { layers: pulsarMetadata.layers, setSeed: () => false, set: () => false }

interface Moment {
    readonly exposure: Exposure
    // 0–1 over the loop
    readonly phase: number
    readonly seconds: number
    // The beams' turn, and turns a second
    readonly turn: number
    readonly rate: number
    readonly options: FlowOptions
}

type Clock = { live: true, seconds: number } | { live: false, phase: number }

export const createPulsar = (rootSeed: number, hold: (mesh: Mesh, build: Promise<void>) => void, bakeLimit = BAKE_LIMIT) => {
    const u = createPulsarUniforms()
    // Radians, negated like every tilt uniform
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
    const [core, , , , , , , field, fieldMiddle, fieldDeep, spark] = u.colors
    const strokeHost = { ...u, strokeColors: [core!, field!, fieldMiddle!, fieldDeep!, spark!] }
    const lines = createStrokes(strokeHost, MOST_LINES, false)
    const arcs = createStrokes(strokeHost, MOST_ARCS, true)
    lines.meshes.forEach((mesh) => { mesh.renderOrder = 1 })
    arcs.meshes.forEach((mesh) => { mesh.renderOrder = 2 })
    const flow = createFlow(u)
    const layer = new Group().add(body, ...beams.map(({ live }) => live), ...lines.meshes, ...arcs.meshes, ...beams.map(({ bake }) => bake), ...flow.meshes)

    let seed = rootSeed
    let knobs = DEFAULT_PULSAR
    let planetKnobs = DEFAULT_KNOBS
    let clock: Clock = { live: true, seconds: 0 }
    let built = ''
    let baked = ''
    let bakedBy: WebGPURenderer | null = null
    // Paused views draw again once a build ends
    let redraws = 0
    let back = false
    const trail = createTrail()
    type Bake = readonly { readonly meshes: readonly Mesh[], readonly target: RenderTarget }[]
    type BuildState = 'building' | 'ready' | 'failed'
    type Builds = WeakMap<WebGPURenderer, BuildState>
    const beamBake: Bake = beams.map(({ bake: mesh }, i) => ({ meshes: [mesh], target: targets[i]! }))
    const flowBake: Bake = [{ meshes: flow.baked, target: flow.target }]
    const builds = new Map<Bake, Builds>([[beamBake, new WeakMap()], [flowBake, new WeakMap()]])

    const extent = (): number => 2 * pulsarReach(knobs)
    const shown = (): PulsarSpec => {
        const posed = { ...knobs, tip: planetKnobs.tip, roll: Math.round(-rotation.value * 180 / Math.PI * 1e6) / 1e6 + 0, pivot: planetKnobs.pivot }
        return clock.live && calm() ? calmed(posed) : posed
    }
    const hertz = (): number => shown().spin
    const fraction = (value: number): number => value - Math.floor(value)

    /* `phase` is 0–1. A still at phase p is the live view at p seconds. */
    const moment = (timing: FrameTiming | undefined): Moment => {
        const spec = shown()
        const still = clock.live && calm()
        if (clock.live || !timing) {
            const seconds = clock.live ? clock.seconds : clock.phase
            const loop = clock.live && calm() ? CALM_LOOP : loopOf(spec.spin, LIVE_LOOP).seconds
            const rate = Math.abs(spec.spin)
            const share = clock.live ? trail.value(back) : back ? -1 : 1
            const wake = Math.abs(share)
            const slowed = { ...spec, shutter: spec.shutter * wake }
            return { exposure: liveExposure(slowed, seconds), phase: fraction(seconds / loop), seconds, turn: seconds * spec.spin, rate, options: { calm: still, open: slowed.shutter / SHUTTER, loop: LIVE_WRAP, back: share < 0, wake } }
        }
        const { loopSeconds: loop, frameSeconds: open } = timing
        const { turns } = loopOf(spec.spin, loop)
        return {
            exposure: loopExposure(spec, clock.phase, loop, open), phase: fraction(clock.phase),
            seconds: clock.phase * loop, turn: clock.phase * turns, rate: Math.abs(turns) / loop, options: { open: openFor(spec, open), loop, back },
        }
    }

    const floatTargets = (renderer: WebGPURenderer): boolean => {
        const { gl } = renderer.backend as unknown as { gl?: WebGL2RenderingContext }
        return !gl || gl.getExtension('EXT_color_buffer_float') !== null
    }

    const bake = (renderer: WebGPURenderer, camera: Camera, scene: Object3D, side: number, bakes: Bake): void => {
        const before = layer.children.map(({ visible }) => visible)
        const target = renderer.getRenderTarget()
        try {
            for (const child of layer.children) child.visible = false
            for (const { meshes, target: into } of bakes) {
                into.setSize(side, side)
                for (const mesh of meshes) mesh.visible = true
                renderer.setRenderTarget(into)
                renderer.setClearColor(0x000000, 0)
                renderer.render(scene, camera)
                for (const mesh of meshes) mesh.visible = false
            }
        } finally {
            layer.children.forEach((child, i) => { child.visible = before[i]! })
            renderer.setRenderTarget(target)
        }
    }

    const bakeState = (renderer: WebGPURenderer, camera: Camera, scene: Object3D, bakes: Bake): BuildState => {
        const states = builds.get(bakes)!
        const state = states.get(renderer)
        if (state) return state
        states.set(renderer, 'building')
        const { depth } = renderer
        const target = renderer.getRenderTarget()
        const meshes = bakes.flatMap((each) => each.meshes)
        try {
            renderer.setRenderTarget(bakes[0]!.target)
            // Must match the target's depth, as in liveView.ts.
            renderer.depth = false
            const running = meshes.map((mesh) => {
                mesh.visible = true
                const build = renderer.compileAsync(mesh, camera, scene as Scene).then(() => buildFailed(renderer, mesh.material as object))
                mesh.visible = false
                return build
            })
            // Not Promise.all: the hold must outlast every compile, even after one rejects
            const done = Promise.allSettled(running).then((results) => {
                states.set(renderer, results.every((result) => result.status === 'fulfilled' && !result.value) ? 'ready' : 'failed')
                redraws += 1
            })
            meshes.forEach((mesh) => { hold(mesh, done) })
        } finally {
            renderer.depth = depth
            renderer.setRenderTarget(target)
        }
        return 'building'
    }

    const prepareFrame = (
        renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, live?: boolean, windowCells?: number,
    ): void => {
        const pixels = u.pixels.value
        const fullCells = bodyFrameCells(pulsarMetadata, pixels, planetKnobs, seed)
        const frame = fullCells / Math.max(1, pixels)
        u.frame.value = frame
        const cells = windowCells ?? fullCells
        const tiled = !live && camera instanceof PerspectiveCamera && camera.view?.enabled
        u.texelArt.value = cells / side
        u.ditherCropOffset.value = tiled ? 0 : Math.round((fullCells - cells) * (side / cells) / 2)
        const spec = shown()
        const { exposure, phase, seconds, turn, rate, options } = moment(timing)
        const { run, tail } = writePulsar(u, spec, seed, exposure, phase)
        const seeded = { ...spec, seed }
        const key = [seed, spec.style, spec.field, spec.size, spec.thickness, spec.twist, spec.star].join()
        if (key !== built) {
            buildField(seeded, lines)
            built = key
        }
        lines.run.value = run
        lines.tail.value = tail
        buildArcs(seeded, phase, u.pulse.value, arcs)
        const closed = spec.style !== 'streamers'
        lines.show(exposure.samples, frame, closed)
        arcs.show(exposure.samples, frame, closed)

        let scene: Object3D = layer
        while (scene.parent) scene = scene.parent
        if (hasFlow(spec) && layer.visible) {
            const meshes = flow.write(spec, seed, seconds, turn, rate, options, { run, tail })
            if (flares(spec) || spec.sweeps > 0) {
                const state = !floatTargets(renderer) ? 'failed' : clock.live ? bakeState(renderer, camera, scene, flowBake) : 'ready'
                flow.lit.visible = state !== 'failed'
                // Straight beams stand in where a browser can't add up light, or can't build its shaders
                if (flares(spec)) for (const { live: cone } of beams) cone.visible = state === 'failed'
                // The frame has no room for more
                if (flares(spec) && state === 'failed') u.beamLength.value = Math.min(u.beamLength.value, sweepOf(spec))
                if (state !== 'failed') bake(renderer, camera, scene, side, [{ meshes: state === 'ready' ? meshes : [], target: flow.target }])
            }
        }
        // Exports build inside render(), under the export's error scopes
        const wanted = exposure.whole && !flares(spec) && (tiled ? fullCells : side) <= bakeLimit && layer.visible && floatTargets(renderer)
            && (!clock.live || bakeState(renderer, camera, scene, beamBake) === 'ready')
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
        // An export's bake is judged only by its frame's error scopes, so it is never reused
        if (bakeKey === baked && bakedBy === renderer && clock.live) return
        bake(renderer, camera, scene, side, beamBake)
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
        // Its blurs and wakes lie behind the way it turns
        pulse: (falls: boolean): void => {
            if (falls !== back) redraws += 1
            back = falls
        },
        trail: {
            step: (dt: number, pace: number, hand: boolean, settled: boolean): void => { if (trail.step(dt, pace, hand, settled, back)) redraws += 1 },
            reset: (): void => { if (trail.reset()) redraws += 1 },
        },
        phasePerQuad: () => -1 / extent() / hertz(),
        phasePerTurn: () => 1 / hertz(),
        spinsRigid: true,
        revision: () => calmChanges() + redraws,
        paletteForSeed: (next: number) => seededColors(next).map((hex) => Color.fromHex(hex)),
        onKnobs: (next: PlanetKnobs) => {
            planetKnobs = next
            knobs = next.pulsar ?? DEFAULT_PULSAR
            const cones = !flares(knobs)
            for (const { live } of beams) live.visible = cones
            flow.wear(knobs)
        },
        prepareFrame,
        reseed: (_: unknown, next: number) => { seed = next },
        updateTime: (_: unknown, seconds: number) => { clock = { live: true, seconds } },
        setCustomTime: (_: unknown, phase: number) => { clock = { live: false, phase } },
        dispose: () => { for (const target of [...targets, flow.target]) target.dispose() },
    }
}
