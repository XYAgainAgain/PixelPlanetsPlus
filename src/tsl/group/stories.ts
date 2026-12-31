import { createRng, deriveSeed } from '../../rng'
import type { StarTypeId } from '../settings'
import { CALM, bodyOf, deadChoice, starChoice, type Part } from './cast'
import { closestOf, distanceOf, lapsFor } from './orbits'
import { settle, type Body, type Center, type Pose, type ShapeId, type StoryId, type System } from './system'

export const SHAPES: Readonly<Record<ShapeId, string>> = { pair: 'Pair', triple: 'Close Pair and a Third', eight: 'Figure-Eight' }

/* A system and the pose that it opens in */
export interface Opening { readonly system: System, readonly pose: Pose }

export const center = (part: Partial<Center> = {}): Center =>
    ({ id: 'ab', circles: null, shape: 'pair', distance: 2, eccentricity: 0, swing: 0, start: 0, laps: 1, ...part })
/* The third star's lap is the loop, so the close pair makes whole laps inside it */
export const settleLaps = <S extends Pick<System, 'bodies' | 'centers'>>(system: S): S => {
    const outer = system.centers.find(({ circles }) => circles === null)!
    const inside = (id: string): number => system.bodies.filter(({ circles }) => circles === id).reduce((sum, { mass }) => sum + mass, 0)
    const all = system.bodies.reduce((sum, { mass }) => sum + mass, 0)
    return { ...system, centers: system.centers.map((each) => (each === outer ? each : { ...each, laps: lapsFor(distanceOf(system, each), distanceOf(system, outer), inside(each.id), all) })) }
}

type Cast = Omit<Part, 'id' | 'circles'>
interface CastPair { readonly parts: readonly [Cast, Cast], readonly distance: number, readonly eccentricity: number }
/* The seed's star, of its type, comes with salt 0 */
const castStory = (story: StoryId, seed: number, type: StarTypeId): CastPair => {
    const next = createRng(deriveSeed(seed, 201)).next
    const between = (low: number, high: number): number => low + (high - low) * next()
    const share = (low: number, high: number): number => Math.round(between(low, high) * 100) / 100
    const kelvin = (low: number, high: number): number => Math.round(low * (high / low) ** next() / 10) * 10
    const star = (salt: number, warm: number, luminosity: number, rest: Partial<Part> = {}): Cast =>
        ({ type: 'star', seed: salt === 0 ? seed : deriveSeed(seed, 202 + salt), choice: starChoice({ kind: 'normal', kelvin: warm, luminosity, held: CALM }), ...rest })
    const dead = (salt: number, rest: Partial<Part> = {}): Cast => ({ type: 'deadStar', seed: salt === 0 ? seed : deriveSeed(seed, 202 + salt), ...rest })
    const whiteDwarf = deadChoice({ kind: 'whiteDwarf', kelvin: kelvin(12_000, 45_000) })
    if (story === 'twins') {
        if (type === 'deadStar') return { parts: [dead(0), dead(1)], distance: between(1.4, 2.4), eccentricity: between(0, 0.3) }
        const warm = kelvin(3400, 20_000)
        return { parts: [star(0, warm, 0.04), star(1, Math.max(2400, Math.round(warm * between(0.86, 0.99) / 10) * 10), 0.04)], distance: between(1.3, 2.2), eccentricity: between(0, 0.2) }
    }
    if (story === 'giantDwarf') {
        const giant = star(type === 'star' ? 0 : 1, kelvin(3300, 4800), share(0.5, 0.95))
        return { parts: [giant, type === 'star' ? star(1, kelvin(2900, 9000), 0.02) : dead(0)], distance: between(1.6, 2.8), eccentricity: between(0, 0.4) }
    }
    if (story === 'clash') {
        const gold = star(type === 'star' ? 0 : 1, kelvin(4100, 4700), share(0.5, 0.7))
        return { parts: [gold, type === 'star' ? star(1, kelvin(11_000, 21_000), 0.05, { size: share(0.45, 0.75) }) : dead(0, { size: share(0.3, 0.5) })], distance: between(1.9, 3.4), eccentricity: between(0, 0.45) }
    }
    if (story === 'spill') {
        const donor = star(1, kelvin(4000, 5000), share(0.2, 0.35), { mass: between(0.6, 1.1) })
        return { parts: [type === 'star' ? star(0, kelvin(9500, 17_000), 0.05, { mass: between(2.4, 4), size: share(0.45, 0.8) }) : dead(0), donor], distance: 0, eccentricity: 0 }
    }
    const giant = star(type === 'star' ? 0 : 1, kelvin(3100, 4400), share(0.45, 0.7), { mass: between(0.8, 1.3) })
    return { parts: [type === 'star' ? dead(1, { choice: whiteDwarf }) : dead(0, { choice: whiteDwarf }), giant], distance: 0, eccentricity: 0 }
}

export const storySystem = (seed: number, story: StoryId, shape: ShapeId, type: StarTypeId): Opening => {
    const { parts: [one, two], distance, eccentricity } = castStory(story, seed, type)
    const next = createRng(deriveSeed(seed, 206)).next
    const pose = { tilt: Math.round((next() * 2 - 1) * 28) + 0, tip: Math.round((next() < 0.5 ? -1 : 1) * (7 + next() * 25)), pivot: Math.floor(next() * 360) }
    const third = (circles: string): Body => {
        const roll = next()
        return bodyOf({ id: 'c', circles, ...(roll < 0.25 ? { type: 'deadStar', seed: deriveSeed(seed, 210) } : {
            type: 'star', seed: deriveSeed(seed, 210), choice: starChoice({ kind: 'normal', kelvin: Math.round(2800 * 4 ** next() / 10) * 10, luminosity: 0.03, held: CALM }),
        }) })
    }
    // The seed's star goes first, and half a turn puts both back in place
    const turned = one.seed !== seed
    const pairIn = (circles: string): readonly [Body, Body] => {
        const [first, second] = turned ? [two, one] : [one, two]
        return [bodyOf({ id: 'a', circles, ...first }), bodyOf({ id: 'b', circles, ...second })]
    }
    const opening = (bodies: readonly Body[], centers: readonly Center[]): Opening => ({ system: { from: story, bodies, centers, stream: null }, pose })
    if (shape === 'eight') {
        const bodies = [...pairIn('abc'), third('abc')]
        return opening(bodies, [center({ id: 'abc', shape: 'eight', distance: settle('distance', 1.32 + next() * 0.5) })])
    }
    const inner = center({
        distance: settle('distance', distance), eccentricity: settle('eccentricity', shape === 'triple' ? Math.min(0.2, eccentricity) : eccentricity),
        swing: (Math.floor(next() * 360) + (turned ? 180 : 0)) % 360, start: Math.floor(next() * 1000) / 1000,
    })
    if (shape === 'pair') return opening(pairIn('ab'), [inner])
    const close = { ...inner, circles: 'abc', distance: Math.min(inner.distance, 1.7) }
    const outer = center({ id: 'abc', distance: 0, eccentricity: settle('eccentricity', next() * 0.15), swing: Math.floor(next() * 360), start: Math.floor(next() * 1000) / 1000 })
    const system = { bodies: [...pairIn('ab'), third('abc')], centers: [outer, close] }
    const { bodies, centers } = settleLaps({ ...system, centers: [{ ...outer, distance: settle('distance', closestOf(system, outer) * (1 + next() * 0.25)) }, close] })
    return opening(bodies, centers)
}
