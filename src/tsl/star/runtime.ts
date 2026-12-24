import { PerspectiveCamera, type Camera, type Group, type WebGPURenderer } from 'three/webgpu'
import { vec2 } from 'three/tsl'
import { bodyFrameCells, buddyOf, hostBody, widenFrame } from '../../export/layout'
import { Color } from '../../palette'
import { calm, calmChanges } from '../calm'
import { diskKnobs, diskOf, standingSpeed, withDiskKnobs, type Disk } from '../disk/spec'
import type { DiskPose } from '../disk/view'
import { DEFAULT_KNOBS, shownCover, type LayerTuning, type PlanetKnobs } from '../knobs'
import { DITHER_MODES, type DitherMode } from '../lightRig'
import type { FrameTiming, QuadPoint } from '../registry'
import type { RingClock, StarHost } from '../ring/common'
import { isDisk, poseOf } from '../ring/spec'
import { liveStretch } from '../ring/system'
import { DRAG_RADIUS } from '../rock/pose'
import type { StarTypeId } from '../settings'
import { PLANETS, type PlanetValues } from '../values'
import { buddyRoom, type BuddyPlace } from './buddy'
import { createBuddyView } from './buddyView'
import { wrapDegrees, type AnyStar } from './choice'
import { modelOf, standingOf, type AnyChoice } from './family'
import { cellsFor } from './frame'
import { fraction, keepPlace } from './motion'
import { starFace } from './shape'
import { SLOTS, loopOf } from './spec'
import type { StarShared } from './uniforms'

export interface Picture<S extends AnyStar = AnyStar, C extends AnyChoice = AnyChoice> {
    readonly star: S
    readonly choice: C
    readonly disk: (DiskPose & { readonly shape: Disk, readonly phase: number }) | null
    // Art pixels across a star of Size 100%
    readonly pixels: number
    readonly dither: DitherMode
    // 0–1
    readonly phase: number
    // Real time per unit of phase
    readonly seconds: number
    readonly live: boolean
    // Degrees from the resting Pivot
    readonly grip: number
}

/* Methods, as in StarModel */
export interface StarScene<S extends AnyStar = AnyStar, C extends AnyChoice = AnyChoice> {
    readonly u: StarShared
    // In the metadata's order
    readonly layers: readonly Group[]
    readonly disk: readonly [far: Group, near: Group]
    /* Can start a shader build; `prepare` never does */
    wear(picture: Picture<S, C>): void
    prepare(picture: Picture<S, C>, cells: number, cropOffset: number): void
    /* StarModel's `reach`, with room for clicked events */
    liveReach(star: S, pixels: number): number
    erupt(at: QuadPoint | null, picture: Picture<S, C>): void
    advance(seconds: number, pace: readonly [number, number]): void
    reset(): void
}

const RING_LIGHT = SLOTS.indexOf('Surface')

const RING_LOOPS = liveStretch(1)
const ringTime = (value: number): number => value - Math.floor(value / RING_LOOPS) * RING_LOOPS

export const createStarBody = (type: StarTypeId, scene: StarScene, rootSeed: number) => {
    const metadata: PlanetValues = PLANETS[type]
    const model = modelOf(type)
    const tuning: LayerTuning = { layers: metadata.layers, setSeed: () => false, set: () => false }
    scene.disk[0].name = 'Disk Far'
    scene.disk[1].name = 'Disk Near'
    const view = createBuddyView()
    // Holders only: the shader uniforms also follow the pulse and the pose
    const pixels = { value: 100 }
    const rotation = { value: 0 }
    const ditherMode = { value: 0 }
    // Replaced on a change, because the scenes compare by identity
    let colors = standingOf(type, rootSeed).colors

    let seed = rootSeed
    let knobs = DEFAULT_KNOBS
    let live = true
    let phase = 0
    // Turns that hold the surface still when the loop changes; `shift` is the phase's jump
    let spin = 0
    let shift: number | null = null
    // At phase 0
    let ringClock: RingClock = [0, 0]
    let fresh = true

    const rest = (): AnyStar => model.rest(seed, model.choiceOf(knobs))
    /* A Cover or Pivot at its rounded standing value draws the exact one */
    const starWith = (calmed: boolean): AnyStar => {
        const { standing, pivot } = rest()
        return model.resolve(seed, model.choiceOf(knobs), {
            scale: knobs.scale, detail: knobs.detail,
            cover: knobs.cover === null || knobs.cover === shownCover(1 - standing.cover) ? standing.cover : knobs.cover,
            tip: knobs.tip,
            pivot: wrapDegrees(knobs.pivot) === wrapDegrees(-pivot) ? pivot : -knobs.pivot,
        }, calmed)
    }
    const host = () => hostBody(metadata, pixels.value, knobs, seed)
    const size = (): number => host().size ?? 1

    const worn = () => {
        const ring = knobs.rings?.find(isDisk)
        return ring?.on ? ring : null
    }
    const diskWith = (calmed: boolean): Disk | null => {
        const ring = worn()
        if (!ring) return null
        const still = calmed && diskKnobs(ring).speed === standingSpeed(ring.disk.look === 'gas')
        return diskOf(still ? withDiskKnobs(ring, { speed: 0 }) : ring, host())
    }
    let resolved: { star: AnyStar, disk: Disk | null, calmed: boolean } | null = null
    const now = () => {
        const calmed = live && calm()
        if (resolved?.calmed !== calmed) resolved = { star: starWith(calmed), disk: diskWith(calmed), calmed }
        return resolved
    }
    const current = (): AnyStar => now().star
    const picture = (timing?: FrameTiming): Picture => {
        const { star, disk } = now()
        const degrees = wrapDegrees(Math.round(-rotation.value * 180 / Math.PI * 1e6) / 1e6)
        const tilt = degrees > 180 ? degrees - 360 : degrees
        // An export keeps 1 apart from 0, so a loop check compares two real frames
        const shown = live || phase < 0 || phase > 1 ? fraction(phase) : phase
        return {
            disk: disk && { shape: disk, ...poseOf(worn()!, { tilt, tip: star.tip }), spin: loopOf(star.knobs).turns, phase: shown + ringClock[0] },
            star: { ...star, tilt, pivot: star.pivot + (live ? spin * 360 : 0), colors },
            choice: model.choiceOf(knobs), pixels: pixels.value, dither: DITHER_MODES[ditherMode.value]!, phase: shown, seconds: timing?.loopSeconds ?? loopOf(star.knobs).seconds, live, grip: star.pivot - rest().pivot,
        }
    }
    const frameCells = (): number => bodyFrameCells(metadata, pixels.value, knobs, seed)
    const buddy = (): BuddyPlace | null => buddyOf(metadata, pixels.value, knobs, seed)
    /* The page writes the buddy's label, so it needs no room here */
    const liveCells = (): number => {
        const place = buddy()
        return widenFrame(frameCells(), Math.max(cellsFor(scene.liveReach(rest(), pixels.value), pixels.value), place ? 2 * buddyRoom(place, false) : 0))
    }
    const change = (): void => {
        resolved = null
        scene.wear(picture())
        view.show(knobs.buddy?.on === true)
    }

    const { u } = scene
    const ringStar: StarHost = {
        // Sized from the true knobs; only the turn is calmed
        body: () => ({ ...host(), turns: loopOf(current().knobs).turns }),
        clocks: (at) => [at + ringClock[0], at * loopOf(current().knobs).turns + ringClock[1]],
        color: () => colors[RING_LIGHT]!,
        face: (middle) => {
            const at = starFace(u, middle.mul(2.0).div(u.pixels)).toVar()
            return vec2(at.x.mul(u.pixels).mul(0.5), at.y)
        },
        depth: u.depth,
    }

    return {
        ringStar,
        uniforms: { pixels, rotation, ditherMode, tuning },
        palette: colors.map((_, slot) => ({
            read: () => Color.fromHex(colors[slot]!),
            write: (color: Color): void => { colors = colors.map((hex, i) => i === slot ? color.toHex() : hex) },
        })),
        buildLayers: () => [...scene.layers],
        extras: [...scene.disk, view.group],
        cover: { uniform: { value: 1 }, forSeed: (next: number): number => 1 - model.rest(next, model.choiceOf(knobs)).standing.cover },
        paletteForSeed: (next: number): Color[] => standingOf(type, next).colors.map((hex) => Color.fromHex(hex)),
        onKnobs: (next: PlanetKnobs): void => {
            const before = loopOf(current().knobs)
            knobs = next
            change()
            if (fresh) return
            const after = loopOf(current().knobs)
            if (after.turns === before.turns && after.churns === before.churns) return
            const from = fraction(phase)
            const place = keepPlace(before, after, { phase: from, spin })
            const jump = place.phase - from
            ringClock = [ringTime(ringClock[0] - jump), ringTime(ringClock[1] + before.turns * phase - after.turns * (phase + jump))]
            spin = place.spin
            shift = (shift ?? 0) + jump
            phase += jump
        },
        prepareFrame: (
            _renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, onStage?: boolean, windowCells?: number,
        ): void => {
            const fullCells = onStage ? liveCells() : frameCells()
            const cells = windowCells ?? fullCells
            const tiled = !onStage && camera instanceof PerspectiveCamera && camera.view?.enabled
            for (const group of [...scene.layers, ...scene.disk]) group.scale.setScalar(fullCells / Math.max(1, pixels.value))
            const place = buddy()
            const shown = onStage || knobs.buddy?.exported ? place : null
            view.show(shown !== null)
            if (shown) view.write(shown, pixels.value, DITHER_MODES[ditherMode.value]!, onStage === true)
            scene.prepare(picture(timing), fullCells, tiled ? 0 : Math.round((fullCells - cells) * (side / cells) / 2))
        },
        // A drag turns Pivot, in degrees, not the clock
        phasePerTurn: () => 360,
        phasePerQuad: () => -360 / (2 * Math.PI * DRAG_RADIUS * size()),
        phasePerSecond: () => 1 / loopOf(current().knobs).seconds,
        spinsRigid: true,
        revision: () => calmChanges() + view.revision(),
        star: {
            size,
            takeShift: (): number | null => { const taken = shift; shift = null; return taken },
            spin: () => -spin * 360,
            ringClock: () => ringClock,
            setRingClock: (clock: RingClock = [0, 0]): void => { ringClock = clock },
            erupt: (at: QuadPoint | null): void => { scene.erupt(at, picture()) },
            advance: (seconds: number, pace: readonly [number, number]): void => { scene.advance(seconds, pace) },
            frameCells: liveCells,
            buddy,
        },
        dispose: view.dispose,
        reseed: (_: unknown, next: number): void => {
            seed = next
            spin = 0
            shift = null
            ringClock = [0, 0]
            scene.reset()
            fresh = true
            change()
        },
        updateTime: (_: unknown, time: number): void => {
            live = true
            phase = time
            fresh = false
        },
        setCustomTime: (_: unknown, time: number): void => {
            live = false
            phase = time
        },
    }
}
