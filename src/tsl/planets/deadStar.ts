import { wornLooks, type DeadChoice } from '../deadStar/choice'
import { deadReach } from '../deadStar/frame'
import { LOOK_FUNCTIONS } from '../deadStar/looks'
import { placeInView, pointOnDead } from '../deadStar/pose'
import { CLICKED, powerAt, type Direction, type Quake } from '../deadStar/quakes'
import { createDeadScene, type Draw } from '../deadStar/scene'
import type { DeadStar } from '../deadStar/spec'
import type { Picture } from '../star/core'
import { createEruptions } from '../star/eruptions'
import { ballOf } from '../star/frame'
import type { Free } from '../star/kept'
import { createStarBody, type StarScene } from '../star/runtime'
import { loopOf } from '../star/spec'
import type { Lit } from '../star/uniforms'

// Seconds
const SETTLE = 1.5

/* `lit` is for a star in a group */
export const createDeadStarScene = (free: Free, lit: Lit | null = null): StarScene<DeadStar, DeadChoice> => {
    const { u, layers, disk, wear, prepare } = createDeadScene(LOOK_FUNCTIONS, free, lit)
    const places: Direction[] = []
    const eruptions = createEruptions<Direction>(CLICKED, (at, slot) => { places[slot] = at })
    const clicked = (): Quake[] => {
        const fades = eruptions.fades()
        return eruptions.clocks().flatMap((age, slot) => (age > 0 && age < 1 ? [{ at: places[slot]!, age, power: powerAt(age) * (1 - fades[slot]!) }] : []))
    }
    // 0–1; a moved Rotation or Churn rerolls the seeded quakes, which must not flash under the hand
    let settled = 1
    let dealt = ''
    const settle = ({ live, star: { seed, knobs } }: Picture<DeadStar, DeadChoice>): void => {
        const { seconds, turns, churns } = loopOf(knobs)
        const now = [seed, seconds, turns, churns].join()
        if (live && dealt && dealt !== now) settled = 0
        dealt = now
    }
    const drawOf = ({ choice, live, ...picture }: Picture<DeadStar, DeadChoice>): Draw =>
        ({ ...picture, looks: wornLooks(picture.star.seed, choice), events: live ? clicked() : [], quakes: live ? settled : 1, show: 'all' })
    return {
        u, layers, disk,
        wear: (picture) => { wear(drawOf(picture)) },
        prepare: (picture, cells, cropOffset) => { settle(picture); prepare(drawOf(picture), cells, cropOffset) },
        liveReach: deadReach,
        erupt: (at, { star, pixels, phase }) => {
            const size = ballOf(star.knobs.size, pixels) / pixels
            const place = at ? pointOnDead((at.x * 2 - 1) / size, (at.y * 2 - 1) / size, star, pixels, phase) : placeInView(star, phase, Math.random)
            if (place) eruptions.erupt(place)
            return place !== null
        },
        erupting: eruptions.running,
        advance: (seconds) => {
            eruptions.advance(seconds)
            settled = Math.min(1, settled + seconds / SETTLE)
        },
        reset: () => {
            eruptions.reset()
            settled = 1
            dealt = ''
        },
    }
}

export const createDeadStar = (rootSeed: number, free: Free) => createStarBody('deadStar', createDeadStarScene(free), rootSeed)
