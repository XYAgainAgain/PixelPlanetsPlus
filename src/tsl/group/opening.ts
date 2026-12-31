import { same, type ChoiceFields } from '../../share/fields'
import { KNOB_LIMITS, STAR_TYPES, TILT_LIMITS, tipLimits, type StarTypeId } from '../settings'
import { modelOf } from '../star/family'
import { remember, sameClass, standingSize } from './cast'
import { realSystem } from './realSystems'
import { rollGroup } from './roll'
import { center, settleLaps, storySystem, type Opening } from './stories'
import { NOVA_IDS, REAL_IDS, SHAPE_IDS, STORY_IDS, STREAM_IDS, SYSTEM_LIMITS, isReal, type Body, type Center, type Hand, type RealId, type ShapeId, type System } from './system'

export { measure } from './measure'
export { groupKnobs, ringedCells, ringsOn, seedsRings, settleRings, standingRings, wearsSeeds } from './ringHosts'
export * from './edit'

export const shapeOf = ({ centers }: Pick<System, 'centers'>): ShapeId => centers.length > 1 ? 'triple' : centers[0]!.shape === 'eight' ? 'eight' : 'pair'

const REMEMBERED = 8
const recent = new Map<string, Opening>()
/* A real system ignores the shape */
export const openingOf = (type: StarTypeId, seed: number, from: System['from'], shape: ShapeId): Opening => {
    if (isReal(from)) return realSystem(from)
    return remember(recent, REMEMBERED, [type, seed, from, shape].join(), () => storySystem(seed, from, shape, type))
}
/* null for a seed whose star is alone */
export const seededOpening = (type: StarTypeId, seed: number): Opening | null => {
    const rolled = rollGroup(seed)
    return rolled && openingOf(type, seed, rolled.story, rolled.shape)
}
/* Where a system's edits start from */
export const castOf = ({ from, bodies, centers }: Pick<System, 'from' | 'bodies' | 'centers'>): Opening => openingOf(bodies[0]!.type, bodies[0]!.seed, from, shapeOf({ centers }))

/* The real system that these stars still are; a hand-set class ends it */
export const realOf = ({ from, bodies }: System): RealId | null => {
    if (!isReal(from)) return null
    const cast = realSystem(from).system.bodies
    return bodies.length === cast.length && bodies.every((body, i) => sameClass(body, cast[i]!)) ? from : null
}
/* A star with another choice, or another star in its place; a new class brings its size and mass */
export const recast = (system: System, id: string, next: Partial<Pick<Body, 'type' | 'seed' | 'choice'>>): System => {
    const bodies = system.bodies.map((was, i): Body => {
        if (was.id !== id) return was
        const star = { id, circles: was.circles, type: was.type, seed: was.seed, choice: was.choice, ...next }
        const fresh = star.type !== was.type || star.seed !== was.seed
        const { radius, mass } = sameClass(star, was) ? was : standingSize(star, castOf(i ? system : { ...system, bodies: [{ ...was, ...star }] }).system.bodies[i])
        return { ...(fresh ? { ...star, size: null } : { ...was, ...star }), radius, mass }
    })
    return settleLaps({ ...system, bodies })
}

const HAND_IDS = ['scale', 'detail', 'cover', 'tilt', 'tip', 'pivot'] as const satisfies readonly (keyof Hand)[]
const HAND = {
    scale: { range: [...KNOB_LIMITS.scale, 0.01] }, detail: { range: [...KNOB_LIMITS.detail, 1] }, cover: { range: [...KNOB_LIMITS.cover, 0.01] },
    tilt: { range: [...TILT_LIMITS, 1] }, tip: { range: [...tipLimits('star'), 1] }, pivot: { range: [...KNOB_LIMITS.pivot, 1] },
} as const
const SHIFT_IDS = ['phase', 'spin'] as const
const SHIFT = { phase: { range: SYSTEM_LIMITS.shift }, spin: { range: SYSTEM_LIMITS.shift } } as const
const SOURCES = [...STORY_IDS, ...REAL_IDS] as const
// Bodies and the center that each circles
const PLACES = { pair: ['ab', 'ab'], triple: ['ab', 'ab', 'abc'], eight: ['abc', 'abc', 'abc'] } as const satisfies Record<ShapeId, readonly string[]>
const CENTERS = {
    pair: [center()], triple: [center({ id: 'abc' }), center({ circles: 'abc' })], eight: [center({ id: 'abc', shape: 'eight' })],
} as const satisfies Record<ShapeId, readonly Center[]>

/* A recipe's group, once it has the lists that systemFields walks */
export const wellFormed = (value: Readonly<Record<string, unknown>>): System => {
    const { bodies, centers } = value as unknown as System
    if (![bodies, centers].every((list) => Array.isArray(list) && list.every(Boolean)) || !centers.length || bodies.length !== PLACES[shapeOf({ centers })].length
        || centers.length > 2 || centers.filter(({ circles }) => circles === null).length !== 1) throw new RangeError('expected a pair, a pair and a third star, or an eight')
    return value as unknown as System
}
/* Everything that a link or a recipe holds, without the ids and laps that it works out. `given` is absent while a link reads. */
export const systemFields = (to: ChoiceFields, type: StarTypeId, seed: number, given?: System): System => {
    const part = <T>(value: T, standing: T, pass: () => T): T => to.changed(value, standing) ? pass() : standing
    const rolled = rollGroup(seed)
    const story = rolled?.story ?? 'twins'
    const from = part(given?.from ?? story, story, () => to.one('from', given?.from ?? story, SOURCES))
    const real = isReal(from) ? realSystem(from).system : null
    if (real && (real.bodies[0]!.type !== type || real.bodies[0]!.seed !== seed)) throw new RangeError(`${from} starts with another star`)
    const usual = real ? shapeOf(real) : rolled?.shape ?? 'pair'
    const wanted = given ? shapeOf(given) : usual
    const shape = part(wanted, usual, () => to.one('shape', wanted, SHAPE_IDS))
    const cast = real && shapeOf(real) === shape ? real : openingOf(type, seed, real ? 'twins' : from, shape).system
    const start = given ?? cast

    const bodies = PLACES[shape].map((circles, i): Body => {
        const place = { id: 'abc'[i]!, circles }
        const known = real?.bodies[i] ?? cast.bodies[i]!
        const base = same({ ...known, ...place }, known) ? known : { ...known, ...place }
        const body = start.bodies[i] ?? base
        const into = to.at(`bodies[${i}]`, body)
        if (!to.changed({ ...body, ...place }, base)) return base
        const first = i === 0
        const bodyType = first ? type : part(body.type, base.type, () => into.one('type', body.type, STAR_TYPES))
        const bodySeed = first ? seed : part(body.seed, base.seed, () => into.seed('seed', body.seed))
        const model = modelOf(bodyType)
        const standingChoice = bodyType === base.type ? base.choice : model.seeded
        const shownChoice = to.reading ? standingChoice : body.choice
        const choice = part(shownChoice, standingChoice, () => model.fields(into.at('choice', shownChoice), bodySeed, shownChoice))
        const star = { ...place, type: bodyType, seed: bodySeed, choice }
        const standing = standingSize(star, base)
        const hand = into.held('hand', body.hand ?? {}, HAND_IDS, HAND)
        const shift = Object.fromEntries(Object.entries(into.held('shift', body.shift ?? {}, SHIFT_IDS, SHIFT)).filter(([, value]) => value))
        const colors = first ? null : into.colors('colors', body.colors, model.rest(bodySeed, choice).colors)
        return {
            ...star,
            radius: part(body.radius, standing.radius, () => into.fiveDigits('radius', body.radius)), mass: part(body.mass, standing.mass, () => into.fiveDigits('mass', body.mass)),
            size: part(body.size, base.size, () => into.number('size', body.size, SYSTEM_LIMITS.size, null)),
            ...(Object.keys(hand).length && { hand }), ...(Object.keys(shift).length && { shift }), ...(colors && { colors }),
        }
    })
    const centers = CENTERS[shape].map((place, i): Center => {
        const base = cast.centers[i]!
        const orbit = start.centers.length === CENTERS[shape].length ? start.centers.find(({ circles }) => (circles === null) === (place.circles === null))! : base
        const into = to.at(`centers[${i}]`, orbit)
        const number = (key: 'distance' | 'eccentricity' | 'swing' | 'start'): number => part(orbit[key], base[key], () => into.step(key, orbit[key], SYSTEM_LIMITS[key]))
        return { ...place, distance: number('distance'), eccentricity: number('eccentricity'), swing: number('swing'), start: number('start') }
    })
    const stream = part(start.stream, cast.stream, () => to.number('stream', start.stream, SYSTEM_LIMITS.stream, null))
    const streamLook = to.pick('streamLook', start.streamLook ?? 'silk', STREAM_IDS, 8, 'silk')
    const novaLook = to.pick('novaLook', start.novaLook ?? 'blast', NOVA_IDS, 8, 'blast')
    const system = settleLaps({ from, bodies, centers, stream, ...(streamLook !== 'silk' && { streamLook }), ...(novaLook !== 'blast' && { novaLook }) })
    return same(system, cast) ? cast : system
}
