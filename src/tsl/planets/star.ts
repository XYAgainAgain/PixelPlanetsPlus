import { calm } from '../calm'
import { lookOf, type StarChoice } from '../star/choice'
import type { Picture } from '../star/core'
import { createEruptions } from '../star/eruptions'
import { starReach } from '../star/frame'
import type { Free } from '../star/kept'
import { LOOK_FIELDS } from '../star/looks'
import { createSway } from '../star/motion'
import { pointOnStar } from '../star/pose'
import { MOST_LAUNCHED } from '../star/prominences'
import { launchReach, type Point } from '../star/prominences/growth'
import { createStarBody, type StarScene } from '../star/runtime'
import { createScene, type Draw } from '../star/scene'
import type { Star } from '../star/spec'
import type { Lit } from '../star/uniforms'

/* `lit` is for a star in a group */
export const createStarScene = (free: Free, lit: Lit | null = null): StarScene<Star, StarChoice> => {
    const scene = createScene(LOOK_FIELDS, free, lit)
    const { farDisk, behind, surface, prominences, front, nearDisk } = scene.groups
    const eruptions = createEruptions<Point>(MOST_LAUNCHED, scene.prominences.launch)
    const sway = createSway()
    const drawOf = ({ choice, live, ...picture }: Picture<Star, StarChoice>): Draw => ({
        ...picture, ...lookOf(choice, picture.star),
        clocks: live ? eruptions.clocks() : [], fades: eruptions.fades(), sway: live ? sway.now() : [0, 0], show: 'all',
    })
    return {
        u: scene.u,
        layers: [surface, front, prominences, behind],
        disk: [farDisk, nearDisk],
        wear: (picture) => { scene.wear(drawOf(picture)) },
        prepare: (picture, cells, cropOffset) => { scene.prepare(drawOf(picture), cells, cropOffset) },
        liveReach: (star) => starReach(star, undefined, launchReach(star.knobs.flares)),
        erupt: (at, { star, pixels, phase }) => {
            const point = at ? pointOnStar(at.x * 2 - 1, at.y * 2 - 1, star, pixels, phase, scene.u.tide) : scene.prominences.activeSpot(Math.random())
            if (point) eruptions.erupt(point)
            return point !== null
        },
        erupting: eruptions.running,
        advance: (seconds, pace) => {
            eruptions.advance(seconds)
            if (calm()) sway.rest()
            else sway.advance(seconds, pace)
        },
        reset: () => {
            eruptions.reset()
            sway.rest()
        },
    }
}

export const createStar = (rootSeed: number, free: Free) => createStarBody('star', createStarScene(free), rootSeed)
