import { PerspectiveCamera, type Camera, type Mesh, type WebGPURenderer } from 'three/webgpu'
import { vec2 } from 'three/tsl'
import { bodyFrameCells, hostBody } from '../../export/layout'
import { Color } from '../../palette'
import { calm, calmChanges } from '../calm'
import { diskKnobs, diskOf, standingSpeed, withDiskKnobs, type Disk } from '../disk/spec'
import { DEFAULT_KNOBS, shownCover, type LayerTuning, type PlanetKnobs } from '../knobs'
import { DITHER_MODES } from '../lightRig'
import type { FrameTiming, QuadPoint } from '../registry'
import type { RingClock, StarHost } from '../ring/common'
import { isDisk, poseOf } from '../ring/spec'
import { liveStretch } from '../ring/system'
import { DRAG_RADIUS } from '../rock/pose'
import { SEEDED_STAR, lookOf, settingsOf, starOf, wrapDegrees } from '../star/choice'
import { createEruptions } from '../star/eruptions'
import { cellsFor, starReach } from '../star/frame'
import { LOOK_FIELDS } from '../star/looks'
import { createSway, fraction, keepPlace } from '../star/motion'
import { pointOnStar } from '../star/pose'
import { MOST_LAUNCHED } from '../star/prominences'
import { launchReach, type Point } from '../star/prominences/growth'
import { createScene, type Draw } from '../star/scene'
import { starFace } from '../star/shape'
import { SLOTS, loopOf, resolveStar, type Star } from '../star/spec'
import type { StarColors } from '../star/palettes'
import { PLANETS } from '../values'

const starMetadata = PLANETS.star

const TUNING: LayerTuning = { layers: starMetadata.layers, setSeed: () => false, set: () => false }
// A star shows 8 at most; the rest wait in case their look comes back
const MOST_MESHES = 16

const RING_LIGHT = SLOTS.indexOf('Surface')

const RING_LOOPS = liveStretch(1)
const ringTime = (value: number): number => value - Math.floor(value / RING_LOOPS) * RING_LOOPS

/* A Cover or Pivot at its rounded standing value draws the exact one */
const starWith = (seed: number, knobs: PlanetKnobs, calmed: boolean): Star => {
    const choice = knobs.star ?? SEEDED_STAR
    const { standing, pivot } = starOf(seed, choice)
    return resolveStar({
        ...settingsOf(seed, choice),
        held: {
            ...choice.held,
            scale: knobs.scale, detail: knobs.detail,
            cover: knobs.cover === null || knobs.cover === shownCover(1 - standing.cover) ? standing.cover : knobs.cover,
        },
        tip: knobs.tip,
        pivot: wrapDegrees(knobs.pivot) === wrapDegrees(-pivot) ? pivot : -knobs.pivot,
    }, calmed)
}

export const createStar = (rootSeed: number, free: (meshes: readonly Mesh[], drop: () => void) => void) => {
    const scene = createScene(LOOK_FIELDS, { most: MOST_MESHES, free })
    const { farDisk, behind, surface, prominences, front, nearDisk } = scene.groups
    const eruptions = createEruptions<Point>(MOST_LAUNCHED, scene.prominences.launch)
    const sway = createSway()
    farDisk.name = 'Disk Far'
    nearDisk.name = 'Disk Near'
    // Holders only: the shader uniforms also follow the pulse and the pose
    const pixels = { value: 100 }
    const rotation = { value: 0 }
    const ditherMode = { value: 0 }
    // Replaced on a change, because scene.ts compares by identity
    let colors = starOf(rootSeed).colors

    let seed = rootSeed
    let knobs = DEFAULT_KNOBS
    let live = true
    let phase = 0
    // Turns that hold the surface still when the loop changes; `shift` is how far the phase moved
    let spin = 0
    let shift: number | null = null
    // At phase 0
    let ringClock: RingClock = [0, 0]
    // A new star has no place to keep
    let fresh = true

    const worn = () => {
        const ring = knobs.rings?.find(isDisk)
        return ring?.on ? ring : null
    }
    const diskWith = (calmed: boolean): Disk | null => {
        const ring = worn()
        if (!ring) return null
        const still = calmed && diskKnobs(ring).speed === standingSpeed(ring.disk.look === 'gas')
        return diskOf(still ? withDiskKnobs(ring, { speed: 0 }) : ring, hostBody(starMetadata, knobs, seed))
    }
    let resolved: { star: Star, disk: Disk | null, calmed: boolean } | null = null
    const now = () => {
        const calmed = live && calm()
        if (resolved?.calmed !== calmed) resolved = { star: starWith(seed, knobs, calmed), disk: diskWith(calmed), calmed }
        return resolved
    }
    const current = (): Star => now().star
    const draw = (): Draw => {
        const { star, disk } = now()
        const degrees = wrapDegrees(Math.round(-rotation.value * 180 / Math.PI * 1e6) / 1e6)
        const tilt = degrees > 180 ? degrees - 360 : degrees
        // An export keeps 1 apart from 0, so a loop check compares two real frames
        const shown = live || phase < 0 || phase > 1 ? fraction(phase) : phase
        return {
            disk: disk && { shape: disk, ...poseOf(worn()!, { tilt, tip: star.tip }), spin: loopOf(star.knobs).turns, phase: shown + ringClock[0] },
            star: { ...star, tilt, pivot: star.pivot + (live ? spin * 360 : 0), colors },
            pixels: pixels.value, dither: DITHER_MODES[ditherMode.value]!, ...lookOf(knobs.star ?? SEEDED_STAR, star),
            phase: shown,
            clocks: live ? eruptions.clocks() : [], fades: eruptions.fades(), sway: live ? sway.now() : [0, 0], grip: star.pivot - starOf(seed, knobs.star).pivot, show: 'all',
        }
    }
    const frameCells = (): number => bodyFrameCells(starMetadata, pixels.value, knobs, seed)
    /* Room for a clicked eruption. Steps of 16 cells keep the dither where an export has it. */
    const liveCells = (): number => {
        const cells = frameCells()
        const star = starOf(seed, knobs.star)
        return cells + 16 * Math.max(0, Math.ceil((cellsFor(starReach(star, undefined, launchReach(star.knobs.flares)), pixels.value) - cells) / 16))
    }
    const change = (): void => {
        resolved = null
        scene.wear(draw())
    }

    const { u } = scene
    const ringStar: StarHost = {
        // Sized from the true knobs; only the turn is calmed
        body: () => ({ ...hostBody(starMetadata, knobs, seed), turns: loopOf(current().knobs).turns }),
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
        uniforms: { pixels, rotation, ditherMode, tuning: TUNING },
        palette: colors.map((_, slot) => ({
            read: () => Color.fromHex(colors[slot]!),
            write: (color: Color): void => { colors = colors.map((hex, i) => i === slot ? color.toHex() : hex) as unknown as StarColors },
        })),
        buildLayers: () => [surface, front, prominences, behind],
        extras: [farDisk, nearDisk],
        cover: { uniform: { value: 1 }, forSeed: (next: number): number => 1 - starOf(next, knobs.star).standing.cover },
        paletteForSeed: (next: number): Color[] => starOf(next).colors.map((hex) => Color.fromHex(hex)),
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
            _renderer: WebGPURenderer, camera: Camera, side: number, _timing?: FrameTiming, onStage?: boolean, windowCells?: number,
        ): void => {
            const fullCells = onStage ? liveCells() : frameCells()
            const cells = windowCells ?? fullCells
            const tiled = !onStage && camera instanceof PerspectiveCamera && camera.view?.enabled
            for (const group of Object.values(scene.groups)) group.scale.setScalar(fullCells / Math.max(1, pixels.value))
            scene.prepare(draw(), fullCells, tiled ? 0 : Math.round((fullCells - cells) * (side / cells) / 2))
        },
        // A drag turns Pivot, in degrees, not the clock
        phasePerTurn: () => 360,
        phasePerQuad: () => -360 / (2 * Math.PI * DRAG_RADIUS),
        phasePerSecond: () => 1 / loopOf(current().knobs).seconds,
        spinsRigid: true,
        revision: calmChanges,
        star: {
            takeShift: (): number | null => { const taken = shift; shift = null; return taken },
            spin: () => -spin * 360,
            ringClock: () => ringClock,
            setRingClock: (clock: RingClock = [0, 0]): void => { ringClock = clock },
            erupt: (at: QuadPoint | null): void => {
                const { star, phase: moment } = draw()
                const point = at ? pointOnStar(at.x * 2 - 1, at.y * 2 - 1, star, pixels.value, moment) : scene.prominences.activeSpot(Math.random())
                if (point) eruptions.erupt(point)
            },
            advance: (seconds: number, pace: readonly [number, number]): void => {
                eruptions.advance(seconds)
                if (calm()) sway.rest()
                else sway.advance(seconds, pace)
            },
            frameCells: liveCells,
        },
        reseed: (_: unknown, next: number): void => {
            seed = next
            spin = 0
            shift = null
            ringClock = [0, 0]
            eruptions.reset()
            sway.rest()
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
