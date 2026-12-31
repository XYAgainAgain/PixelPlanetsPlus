import { hostBody } from '../../export/layout'
import { calm } from '../calm'
import { diskKnobs, diskOf, standingSpeed, withDiskKnobs, type Disk } from '../disk/spec'
import type { DiskPose } from '../disk/view'
import { DEFAULT_KNOBS, shownCover, type PlanetKnobs } from '../knobs'
import type { DitherMode } from '../lightRig'
import type { RingClock } from '../ring/common'
import { isDisk, poseOf } from '../ring/spec'
import { liveStretch } from '../ring/system'
import type { StarTypeId } from '../settings'
import { PLANETS } from '../values'
import { wrapDegrees, type AnyStar } from './choice'
import { modelOf, standingOf, type AnyChoice } from './family'
import { fraction, keepPlace, wrap, type Place } from './motion'
import { loopOf, type Loop, type StarKnobs } from './spec'

export interface Picture<S extends AnyStar = AnyStar, C extends AnyChoice = AnyChoice> {
    readonly star: S
    // Often the one object that every default star shares
    readonly choice: Readonly<C>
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

export interface StarClock {
    readonly phase: number
    readonly live: boolean
    // True until a live frame, because a star that nobody has seen can't jump
    readonly fresh: boolean
}
/* What can change on every frame */
export interface StarFrame {
    readonly dither: DitherMode
    // Degrees
    readonly tilt: number
    // Absent leaves the star's Tip
    readonly tip?: number
    // Turns, before the Pivot, on a star that a partner locks; absent lets the star turn by its loop
    readonly held?: number
    // Real time per unit of phase; absent means the loop's
    readonly seconds?: number
    // Added to the star's Heat, for a nova's flash
    readonly warmth?: number
    // Degrees that a hand has turned the star since its knobs were last set
    readonly turn?: number
}

// One object, so a reseed at rest reads as no move
const HOME: Place = { phase: 0, spin: 0 }

const RING_LOOPS = liveStretch(1)
const ringTime = (value: number): number => value - Math.floor(value / RING_LOOPS) * RING_LOOPS

/* One star without a scene. The caller keeps the clock, because stars in a group share one. */
export const createStarCore = (type: StarTypeId, rootSeed: number) => {
    const model = modelOf(type)
    // A holder only: the shader uniform also follows the pulse
    const pixels = { value: 100 }
    // Replaced on a change, because the scenes compare by identity
    let colors = standingOf(type, rootSeed).colors

    let seed = rootSeed
    let knobs = DEFAULT_KNOBS
    // On top of the shared phase and Pivot, so the surface holds still when the loop changes
    let place = HOME
    let locked = false
    let sharedLoop: number | undefined
    // At shared phase 0
    let ringClock: RingClock = [0, 0]

    const rest = (): AnyStar => model.rest(seed, model.choiceOf(knobs))
    /* A Cover or Pivot at its rounded standing value draws the exact one */
    const starWith = (calmed: boolean): AnyStar => {
        const { standing, pivot } = rest()
        const star = model.resolve(seed, model.choiceOf(knobs), {
            scale: knobs.scale, detail: knobs.detail,
            cover: knobs.cover === null || knobs.cover === shownCover(1 - standing.cover) ? standing.cover : knobs.cover,
            tip: knobs.tip,
            pivot: wrapDegrees(knobs.pivot) === wrapDegrees(-pivot) ? pivot : -knobs.pivot,
        }, calmed)
        return sharedLoop === undefined ? star : { ...star, knobs: { ...star.knobs, loop: sharedLoop } }
    }
    const host = () => hostBody(PLANETS[type], pixels.value, knobs, seed)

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
    const now = (live: boolean) => {
        const calmed = live && calm()
        if (resolved?.calmed !== calmed) resolved = { star: starWith(calmed), disk: diskWith(calmed), calmed }
        return resolved
    }
    const loop = (live: boolean): Loop => loopOf(now(live).star.knobs)

    const keepStill = ({ phase, live, fresh }: StarClock, alter: () => void): void => {
        const before = loop(live)
        alter()
        resolved = null
        if (fresh || !live) return
        const after = loop(live)
        if (after.turns === before.turns && after.churns === before.churns) return
        const from = fraction(phase + place.phase)
        const next = keepPlace(before, after, { phase: from, spin: place.spin })
        place = { phase: fraction(place.phase + next.phase - from), spin: locked ? place.spin : next.spin }
        ringClock = [ringClock[0], ringTime(ringClock[1] + (before.turns - after.turns) * phase)]
    }

    return {
        model, pixels, rest, host, loop,
        seed: () => seed,
        knobs: () => knobs,
        colors: () => colors,
        place: () => place,
        setPlace: (next: Partial<Place> = HOME): void => { place = { ...HOME, ...next } },
        ringClock: () => ringClock,
        /* The same clock where the star's phase is 0, for a link */
        savedRingClock: (live: boolean): RingClock => [ringTime(ringClock[0] - place.phase), ringTime(ringClock[1] - loop(live).turns * place.phase)],
        /* Without what a StarFrame adds */
        star: (live: boolean): AnyStar => now(live).star,
        paint: (slot: number, color: string): void => { colors = colors.map((hex, i) => i === slot ? color : hex) },
        repaint: (next: readonly string[]): void => { colors = next },
        setRingClock: (clock: RingClock): void => { ringClock = clock },
        setKnobs: (next: PlanetKnobs, clock: StarClock): void => { keepStill(clock, () => { knobs = next }) },
        /* Seconds of the loop that a group shares, in which turns and churn cycles round to whole numbers */
        setLoop: (seconds: number, clock: StarClock): void => { if (seconds !== sharedLoop) keepStill(clock, () => { sharedLoop = seconds }) },
        /* Call it after an edit, with the turns that a partner gives before it and after it, or null while the star turns freely */
        setLock: (before: number | null, after: number | null, { phase, live, fresh }: StarClock): void => {
            locked = after !== null
            if (fresh || !live || locked === (before !== null)) return
            const free = loop(live).turns * fraction(phase + place.phase)
            place = { ...place, spin: fraction(place.spin + (before ?? free) - (after ?? free)) }
        },
        reseed: (next: number): void => {
            seed = next
            place = HOME
            ringClock = [0, 0]
            resolved = null
        },
        picture: ({ phase, live }: StarClock, { dither, tilt, tip, held, seconds, warmth = 0, turn = 0 }: StarFrame): Picture => {
            const { star: resting, disk } = now(live)
            const { turns, seconds: standing } = loopOf(resting.knobs)
            // An export keeps 1 apart from 0, so a loop check compares two real frames
            const framed = (value: number): number => live || value < 0 || value > 1 ? fraction(value) : value
            const at = framed(phase + place.phase)
            const pose = { tilt, tip: tip ?? resting.tip }
            const star = { ...resting, ...pose, colors, ...(sharedLoop === undefined ? { pivot: resting.pivot + place.spin * 360 } : {
                // Kept off a whole turn, where rounding could split phase 0 from 1
                pivot: (wrap((resting.pivot + turn) / 360 + (held ?? turns * at) + place.spin + 2 ** -18) - at) * 360,
                knobs: { ...resting.knobs, rotation: 60 / sharedLoop, warmth: (resting.knobs as StarKnobs).warmth + warmth },
            }) }
            return {
                star, disk: disk && { shape: disk, ...poseOf(worn()!, pose), spin: loopOf(star.knobs).turns, phase: framed(phase) + ringClock[0] },
                choice: model.choiceOf(knobs), pixels: pixels.value, dither, phase: at, seconds: seconds ?? standing, live, grip: resting.pivot + turn - rest().pivot,
            }
        },
    }
}
