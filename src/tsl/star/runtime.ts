import { PerspectiveCamera, type Camera, type Group, type WebGPURenderer } from 'three/webgpu'
import { bodyFrameCells, buddyOf, widenFrame } from '../../export/layout'
import { Color } from '../../palette'
import { calmChanges } from '../calm'
import type { LayerTuning, PlanetKnobs } from '../knobs'
import { DITHER_MODES } from '../lightRig'
import type { FrameTiming, QuadPoint } from '../registry'
import type { RingClock, StarHost } from '../ring/common'
import { DRAG_RADIUS } from '../rock/pose'
import type { StarTypeId } from '../settings'
import { PLANETS, type PlanetValues } from '../values'
import { buddyRoom, type BuddyPlace } from './buddy'
import { createBuddyView } from './buddyView'
import { wrapDegrees, type AnyStar } from './choice'
import { createStarCore, type Picture, type StarClock } from './core'
import { standingOf, type AnyChoice } from './family'
import { cellsFor } from './frame'
import { ringFace } from './shape'
import { SLOTS } from './spec'
import type { StarShared } from './uniforms'

/* Methods, as in StarModel */
export interface StarScene<S extends AnyStar = AnyStar, C extends AnyChoice = AnyChoice> {
    readonly u: StarShared
    // In the metadata's order
    readonly layers: readonly Group[]
    readonly disk: readonly [far: Group, near: Group]
    /* Can start a shader build; `prepare` never does */
    wear(picture: Picture<S, C>): void
    prepare(picture: Picture<S, C>, cells: number, cropOffset: readonly [number, number]): void
    /* StarModel's `reach`, with room for clicked events */
    liveReach(star: S, pixels: number): number
    /* False for a place off the star */
    erupt(at: QuadPoint | null, picture: Picture<S, C>): boolean
    /* True while a clicked event needs the live reach */
    erupting(): boolean
    advance(seconds: number, pace: readonly [number, number]): void
    reset(): void
}

const RING_LIGHT = SLOTS.indexOf('Surface')

/* Degrees from −180 to 180 for a planet's rotation in radians */
export const tiltOf = (rotation: number): number => {
    const degrees = wrapDegrees(Math.round(-rotation * 180 / Math.PI * 1e6) / 1e6)
    return degrees > 180 ? degrees - 360 : degrees
}

export const createStarBody = (type: StarTypeId, scene: StarScene, rootSeed: number) => {
    const metadata: PlanetValues = PLANETS[type]
    const core = createStarCore(type, rootSeed)
    const { model, pixels } = core
    const tuning: LayerTuning = { layers: metadata.layers, setSeed: () => false, set: () => false }
    scene.disk[0].name = 'Disk Far'
    scene.disk[1].name = 'Disk Near'
    const view = createBuddyView()
    // Holders only: the shader uniforms also follow the pose
    const rotation = { value: 0 }
    const ditherMode = { value: 0 }

    let clock: StarClock = { phase: 0, live: true, fresh: true }

    const size = (): number => core.host().size ?? 1
    const picture = (timing?: FrameTiming): Picture =>
        core.picture(clock, { dither: DITHER_MODES[ditherMode.value]!, tilt: tiltOf(rotation.value), seconds: timing?.loopSeconds })
    const frameCells = (): number => bodyFrameCells(metadata, pixels.value, core.knobs(), core.seed())
    const buddy = (): BuddyPlace | null => buddyOf(metadata, pixels.value, core.knobs(), core.seed())
    /* The page writes the buddy's label, so it needs no room here */
    const liveCells = (): number => {
        const place = buddy()
        return widenFrame(frameCells(), Math.max(cellsFor(scene.liveReach(core.rest(), pixels.value), pixels.value), place ? 2 * buddyRoom(place, false) : 0))
    }
    const change = (): void => {
        scene.wear(picture())
        view.show(core.knobs().buddy?.on === true)
    }

    const { u } = scene
    const ringStar: StarHost = {
        // Sized from the true knobs; only the turn is calmed
        body: () => ({ ...core.host(), turns: core.loop(clock.live).turns }),
        clocks: (at) => {
            const [loops, turned] = core.ringClock()
            return [at + loops, at * core.loop(clock.live).turns + turned]
        },
        color: () => core.colors()[RING_LIGHT]!,
        face: ringFace(u),
        depth: u.depth,
    }

    return {
        ringStar,
        uniforms: { pixels, rotation, ditherMode, tuning },
        palette: core.colors().map((_, slot) => ({
            read: () => Color.fromHex(core.colors()[slot]!),
            write: (color: Color): void => { core.paint(slot, color.toHex()) },
        })),
        buildLayers: () => [...scene.layers],
        extras: [...scene.disk, view.group],
        cover: { uniform: { value: 1 }, forSeed: (next: number): number => 1 - model.rest(next, model.choiceOf(core.knobs())).standing.cover },
        paletteForSeed: (next: number): Color[] => standingOf(type, next).colors.map((hex) => Color.fromHex(hex)),
        onKnobs: (next: PlanetKnobs): void => {
            core.setKnobs(next, clock)
            change()
        },
        prepareFrame: (
            _renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, onStage?: boolean, windowCells?: number,
        ): void => {
            const fullCells = onStage ? liveCells() : frameCells()
            const cells = windowCells ?? fullCells
            const tiled = !onStage && camera instanceof PerspectiveCamera && camera.view?.enabled
            for (const group of [...scene.layers, ...scene.disk]) group.scale.setScalar(fullCells / Math.max(1, pixels.value))
            const shown = onStage || core.knobs().buddy?.exported ? buddy() : null
            view.show(shown !== null)
            if (shown) view.write(shown, pixels.value, DITHER_MODES[ditherMode.value]!, onStage === true)
            const crop = tiled ? 0 : Math.round((fullCells - cells) * (side / cells) / 2)
            scene.prepare(picture(timing), fullCells, [crop, crop])
        },
        // A drag turns Pivot, in degrees, not the clock
        phasePerTurn: () => 360,
        phasePerQuad: () => -360 / (2 * Math.PI * DRAG_RADIUS * size()),
        phasePerSecond: () => 1 / core.loop(clock.live).seconds,
        spinsRigid: true,
        revision: () => calmChanges() + view.revision(),
        star: {
            size,
            place: core.place,
            ringClock: () => core.savedRingClock(clock.live),
            setRingClock: (next: RingClock = [0, 0]): void => { core.setRingClock(next) },
            erupt: (at: QuadPoint | null): void => { scene.erupt(at, picture()) },
            advance: (seconds: number, pace: readonly [number, number]): void => { scene.advance(seconds, pace) },
            frameCells: () => liveCells(),
            buddy,
        },
        dispose: view.dispose,
        reseed: (_: unknown, next: number): void => {
            core.reseed(next)
            scene.reset()
            clock = { ...clock, fresh: true }
            change()
        },
        updateTime: (_: unknown, time: number): void => {
            clock = { phase: time, live: true, fresh: false }
        },
        setCustomTime: (_: unknown, time: number): void => {
            clock = { ...clock, phase: time, live: false }
        },
    }
}
