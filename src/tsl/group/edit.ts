/* Free of three.js. Edits of a group and its stars. */
import { createRng, deriveSeed } from '../../rng'
import type { DeadStar } from '../deadStar/spec'
import { EVERYONE, type RingSpec } from '../ring/spec'
import { hundredths, type StarTypeId } from '../settings'
import { modelOf, standingOf, type AnyChoice } from '../star/family'
import { STAR_CARDS, type StarLocks } from '../star/follow'
import type { Star } from '../star/spec'
import { CALM, standingSize, starChoice } from './cast'
import { castOf, openingOf, recast, seededOpening, shapeOf } from './opening'
import { closestOf, distanceOf, spillOf } from './orbits'
import { rollGroup } from './roll'
import { settleLaps, type Opening } from './stories'
import { isReal, settle, type Body, type Center, type Hand, type ShapeId, type StoryId, type System } from './system'

const LETTERS = ['a', 'b', 'c'] as const

const storyOf = (from: System['from']): StoryId => isReal(from) ? 'twins' : from
/* A real system's name can't outlive its first star */
const sourceFor = (type: StarTypeId, seed: number, from: System['from']): System['from'] => {
    if (!isReal(from)) return from
    const [first] = openingOf(type, seed, from, 'pair').system.bodies
    return first!.type === type && first!.seed === seed ? from : rollGroup(seed)?.story ?? 'twins'
}

/* The values that differ from the star's standing ones */
export const handFrom = ({ type, seed, choice }: Pick<Body, 'type' | 'seed' | 'choice'>, values: { readonly [K in keyof Hand]?: number | null | undefined }): Hand | undefined => {
    const standing: Readonly<Record<string, unknown>> = { ...standingOf(type, seed, choice), cover: null }
    const moved = Object.entries(values).filter(([key, value]) => value != null && value !== standing[key])
    return moved.length ? Object.fromEntries(moved) as Hand : undefined
}
/* What a star's sliders show. A null Cover follows the seed. */
export const shownOf = ({ type, seed, choice, hand }: Body) => ({ ...standingOf(type, seed, choice), cover: null as number | null, ...hand })
/* `undefined` takes a part away */
export const withStar = (system: System, id: string, part: { readonly [K in keyof Body]?: Body[K] | undefined }): System => ({
    ...system, bodies: system.bodies.map((body) => body.id !== id ? body : Object.fromEntries(Object.entries({ ...body, ...part }).filter(([, value]) => value !== undefined)) as unknown as Body),
})
/* null, or the star's standing value, ends a hand edit */
export const withHand = (system: System, id: string, change: Parameters<typeof handFrom>[1]): System => {
    const body = system.bodies.find((each) => each.id === id)!
    return withStar(system, id, { hand: handFrom(body, { ...body.hand, ...change }) })
}

// Solar radii, then kelvin
const GIANT = 10
const HOT = 9500
const GOLD = [3900, 5300] as const
/* Stories where the first star can play its part */
const storiesFor = (type: StarTypeId, star: Star | DeadStar, radius: number): readonly StoryId[] => {
    if (type === 'deadStar') return (star as DeadStar).kind === 'whiteDwarf' ? ['feeder', 'feeder', 'giantDwarf', 'clash'] : ['spill', 'giantDwarf', 'clash']
    if (radius >= GIANT) return ['feeder', 'giantDwarf']
    return star.kelvin >= HOT ? ['spill', 'twins'] : star.kelvin >= GOLD[0] && star.kelvin <= GOLD[1] ? ['clash', 'twins'] : ['twins']
}
/* Adds a companion that suits a lone star */
export const pairUp = (first: Pick<Body, 'type' | 'seed' | 'choice' | 'hand'>): Opening => {
    const { type, seed, choice, hand } = first
    const star = modelOf(type).rest(seed, choice) as Star | DeadStar
    const next = createRng(deriveSeed(seed, 211)).next
    const stories = storiesFor(type, star, modelOf(type).radius(star, choice))
    const story = stories[Math.floor(next() * stories.length)]!
    const { system, pose } = openingOf(type, seed, story, 'pair')
    const [cast, partner] = system.bodies as readonly [Body, Body]
    const one = { id: 'a', circles: 'ab', type, seed, choice }
    const { radius, mass } = standingSize(one, cast)
    const twin = story === 'twins' && type === 'star' ? starChoice({ kind: 'normal', kelvin: Math.max(2400, Math.round(Math.min(40_000, star.kelvin) * (0.86 + 0.13 * next()) / 10) * 10), luminosity: 0.04, held: CALM }) : null
    const other = twin ? { ...partner, choice: twin, ...standingSize({ ...partner, choice: twin }, undefined) } : partner
    return { system: settleLaps({ ...system, bodies: [{ ...one, radius, mass, size: null, ...(hand && { hand }) }, other] }), pose }
}
export const addThird = (system: System): System => {
    const { type, seed } = system.bodies[0]!
    const cast = openingOf(type, seed, storyOf(system.from), 'triple').system
    const third = cast.bodies[2]!
    const outer = cast.centers.find(({ circles }) => circles === null)!
    const close: Center = { ...system.centers[0]!, circles: outer.id }
    const next = { ...system, bodies: [...system.bodies, third], centers: [outer, close] }
    return settleLaps({ ...next, centers: [{ ...outer, distance: settle('distance', closestOf(next, outer) * 1.12) }, close] })
}

interface Left {
    // The first of those that stay, with its painted colors
    readonly first: Body
    // null for a star that stays alone
    readonly system: System | null
    // Old IDs to new ones
    readonly letters: ReadonlyMap<string, string>
}
export const removeStar = (system: System, id: string): Left => {
    const rest = system.bodies.filter((body) => body.id !== id)
    const first = rest[0]!
    const letters = new Map(rest.map((body, i) => [body.id, LETTERS[i]!]))
    if (rest.length < 2) return { first, system: null, letters }
    const from = sourceFor(first.type, first.seed, system.from)
    const [one, two] = rest as [Body, Body]
    const orbit = shapeOf(system) === 'eight' ? openingOf(first.type, first.seed, storyOf(from), 'pair').system.centers[0]!
        : system.centers.find(({ id: center, circles }) => one.circles === two.circles ? center === one.circles : circles === null)!
    const bodies = rest.map((body, i): Body => {
        const { colors, ...bare } = body
        return { ...bare, id: LETTERS[i]!, circles: 'ab', ...(i > 0 && colors && { colors }) }
    })
    return { first, system: settleLaps({ ...system, from, bodies, centers: [{ ...orbit, id: 'ab', circles: null, laps: 1 }] }), letters }
}

/* Moves three stars between a close pair with a third and a figure-eight. `kept` holds the orbits of an earlier visit. */
export const reshape = (system: System, shape: Exclude<ShapeId, 'pair'>, kept?: readonly Center[]): System => {
    const { type, seed } = system.bodies[0]!
    const cast = openingOf(type, seed, storyOf(system.from), shape).system
    return settleLaps({ ...system, bodies: system.bodies.map((body, i) => ({ ...body, circles: cast.bodies[i]!.circles })), centers: kept ?? cast.centers })
}

export const centerOf = ({ centers }: Pick<System, 'centers'>, outer: boolean): Center =>
    centers.find(({ circles }) => (circles === null) === outer) ?? centers[0]!
export const moveOrbit = (system: System, outer: boolean, change: Partial<Pick<Center, 'distance' | 'eccentricity'>>): System => {
    const moved = centerOf(system, outer)
    const settled = Object.fromEntries(Object.entries(change).map(([key, value]) => [key, settle(key as keyof typeof change, value)]))
    return settleLaps({ ...system, centers: system.centers.map((center) => center === moved ? { ...center, ...settled } : center) })
}
/* null goes back to the star's real size */
export const resize = (system: System, id: string, size: number | null): System =>
    settleLaps(withStar(system, id, { size: size === null ? null : settle('size', size) }))

/* A star with another choice, or another star in its place. `locked` cards keep what they show. */
export const replaceStar = (system: System, id: string, change: Partial<Pick<Body, 'type' | 'seed' | 'choice'>>, locked: StarLocks = () => false): System => {
    const was = system.bodies.find((body) => body.id === id)!
    const to = { type: was.type, seed: was.seed, ...change }
    const { keepLocks, seeded } = modelOf(to.type)
    const from = to.type === was.type ? was : { seed: to.seed, choice: seeded }
    const next = { ...to, choice: keepLocks(from, to.seed, to.choice ?? from.choice, locked) }
    const isFirst = id === system.bodies[0]!.id
    const changed = recast(isFirst ? { ...system, from: sourceFor(next.type, next.seed, system.from) } : system, id, next)
    if (next.type === was.type && next.seed === was.seed) return changed
    // A new star starts without its hand edits, except those on a locked card
    const [old, standing] = [standingOf(was.type, was.seed, was.choice), standingOf(next.type, next.seed, next.choice)]
    const { scale, detail, cover, tilt, tip, pivot } = { ...old, cover: hundredths(old.cover), ...was.hand }
    const hand = handFrom(next, { ...(locked('surface') && { scale, detail, cover }), ...(locked('pose') && { tilt, tip, pivot }) })
    const shown = was.colors ?? old.colors
    const colors = !isFirst && locked('star') && next.type === was.type && shown.join() !== standing.colors.join() ? shown : undefined
    return settleLaps(withStar(changed, id, { hand, colors, ...(locked('star') && { size: was.size }) }))
}
/* The choice of a rerolled star. A Kind that no story gave it stays. */
export const freshChoice = (system: System, id: string): AnyChoice => {
    const { type, seed } = system.bodies[0]!
    const at = system.bodies.findIndex((body) => body.id === id)
    const { type: kept, choice } = system.bodies[at]!
    // A real system never cast the star that a hand added to it, and a figure-eight can hold the stars of a triple
    const from = castOf(system).system.bodies[at] ? system.from : storyOf(system.from)
    const casts = [shapeOf(system), 'triple' as const].slice(0, at < 2 ? 1 : 2).map((shape) => openingOf(type, seed, from, shape).system.bodies[at])
    const kind = casts.some((cast) => cast?.type === kept && cast.choice.kind === choice.kind) ? 'seeded' : choice.kind
    return { ...modelOf(kept).seeded, ...(kept === 'star' && at > 0 && { held: CALM }), kind } as AnyChoice
}

/* Stars past those that the seed, or the real system, came with */
export const addedTo = (system: System): number => {
    const { type, seed } = system.bodies[0]!
    return system.bodies.length - ((isReal(system.from) ? castOf(system) : seededOpening(type, seed))?.system.bodies.length ?? 1)
}
/* The same number of stars after a reroll to `toSeed`. A star with a locked card keeps what that card shows. */
export const rerollGroup = (was: System, toSeed: number, locks: (id: string) => StarLocks, orbitLocked: boolean): Opening => {
    const { bodies, centers } = was
    const shape = shapeOf(was)
    const [lone] = replaceStar(was, bodies[0]!.id, { seed: toSeed, choice: freshChoice(was, bodies[0]!.id) }, locks(bodies[0]!.id)).bodies as readonly [Body]
    const { system: pair, pose } = pairUp(lone)
    const three = bodies.length < 3 ? pair : addThird(pair)
    const fresh = shape === 'eight' ? reshape(three, shape) : three
    const stars = fresh.bodies.map((body, i): Body => {
        const { id } = bodies[i]!
        const choice = freshChoice(was, id)
        const star = i === 0 ? { ...body, size: lone.size }
            : choice.kind !== 'seeded' || STAR_CARDS.some(locks(id)) ? replaceStar(was, id, { seed: body.seed, choice }, locks(id)).bodies[i]! : body
        return { ...star, circles: body.circles }
    })
    return { system: settleLaps({
        // What the card shows, since other stars could need another distance or spill more
        ...(orbitLocked ? { ...was, from: fresh.from, centers: centers.map((center) => ({ ...center, distance: settle('distance', distanceOf(was, center)) })), stream: shape === 'eight' ? was.stream : settle('stream', spillOf(was)?.flow ?? 0) } : fresh),
        bodies: stars,
    }), pose }
}

/* A ring stays with its star, and leaves with it */
export const ringsAfter = (rings: readonly RingSpec[], letters: ReadonlyMap<string, string>): readonly RingSpec[] => rings.flatMap((ring): readonly RingSpec[] => {
    const circles = ring.circles === EVERYONE ? EVERYONE : letters.get(ring.circles ?? 'a')
    return circles ? [circles === ring.circles ? ring : { ...ring, circles }] : []
})
