/* Free of three.js. Lengths are widths of the widest star; x runs right, y down, z toward the viewer. */
import { EIGHT_GAP, EIGHT_REACH, eightAt } from '../../shared/star/figureEight.js'
import { shapeOf, type Shape } from '../../shared/star/roche.js'
import { SWELL } from '../star/frame'
import { wrap } from '../star/motion'
import type { Star } from '../star/spec'
import { starFor } from './cast'
import type { Body, Center, Pose, System } from './system'

const TAU = 2 * Math.PI
const DEGREE = Math.PI / 180
type Orbiting = Pick<System, 'bodies' | 'centers'>
/* Cached by the identity of `bodies` and `centers`, and then by key */
const perSystem = <K, V>(find: (system: Orbiting, key: K) => V) => {
    const known = new WeakMap<readonly Body[], WeakMap<readonly Center[], Map<K, V>>>()
    return (system: Orbiting, key: K): V => {
        const byCenters = known.get(system.bodies) ?? new WeakMap<readonly Center[], Map<K, V>>()
        known.set(system.bodies, byCenters)
        const found = byCenters.get(system.centers) ?? new Map<K, V>()
        byCenters.set(system.centers, found)
        const value = found.get(key) ?? find(system, key)
        found.set(key, value)
        return value
    }
}
const rootOf = ({ centers }: Pick<System, 'centers'>): Center => centers.find(({ circles }) => circles === null)!
export const isEight = (system: Pick<System, 'centers'>): boolean => rootOf(system).shape === 'eight'

const LEAST_WIDTH = 1 / 6
// Radius over the widest's, above which a width is true to scale
const SQUEEZED = 0.2

export const ease = (from: number, to: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

const squeeze = (ratio: number): number => ratio >= SQUEEZED ? ratio : LEAST_WIDTH + (SQUEEZED - LEAST_WIDTH) * Math.sqrt(Math.max(0, ratio) / SQUEEZED)
/* By body, the widest at 1 */
export const widthsOf = (system: Orbiting): readonly number[] => {
    const { bodies } = system
    if (isEight(system)) return bodies.map(() => 1)
    const most = Math.max(...bodies.map(({ radius }) => radius))
    const raw = bodies.map(({ radius, size }) => size ?? squeeze(radius / most))
    const widest = Math.max(...raw)
    return raw.map((width) => Math.max(LEAST_WIDTH, width / widest))
}

type Member = { readonly id: string, readonly mass: number, readonly bodies: readonly number[] }
// Masses are squeezed as sizes are, or a light star would swing far out and shrink the picture
const weigh = (mass: number): number => Math.sqrt(mass)
const membersOf: (system: Orbiting, id: string) => readonly Member[] = perSystem((system, id) => [
    ...system.centers.filter(({ circles }) => circles === id).map((center): Member => {
        const inside = membersOf(system, center.id)
        return { id: center.id, mass: inside.reduce((sum, { mass }) => sum + mass, 0), bodies: inside.flatMap(({ bodies }) => bodies) }
    }),
    ...system.bodies.flatMap((body, i): Member[] => (body.circles === id ? [{ id: body.id, mass: body.mass, bodies: [i] }] : [])),
])
/* How far out the first member sits, as a share of the separation */
const shareOf = (a: Member, b: Member): number => weigh(b.mass) / (weigh(a.mass) + weigh(b.mass))

const ratioOf = (mass: number, partner: number): number => Math.min(10, Math.max(0.1, mass / partner))
/* The lobe's mean radius, as a share of the separation (Eggleton 1983) */
const lobeOf = (mass: number, partner: number): number => {
    const third = Math.cbrt(ratioOf(mass, partner))
    return 0.49 * third * third / (0.6 * third * third + Math.log(1 + third))
}
const pulls = (body: Body): boolean => body.type === 'star'

/* A star's edge at its pulse's widest and its outline's highest, over its mean radius */
export const swellOf = (body: Body): number => {
    const { pulse, outline } = body.type === 'star' ? (starFor(body) as Star).knobs : { pulse: 0, outline: 0 }
    return (1 + pulse * SWELL) * (1 + outline)
}
/* The least gap, `from` or more, where drawn points don't cross. `pulled` assumes full length, as a third star can cause. */
const clearOf = (from: number, a: Body, b: Body, halfA: number, halfB: number, pulled: boolean): number => {
    const tip = (one: Body, other: Body, half: number, gap: number): number =>
        half * swellOf(one) * (pulls(one) ? shapeOf(ratioOf(one.mass, other.mass), pulled ? 1 : Math.min(1, half / gap / lobeOf(one.mass, other.mass))).plane[0]! : 1)
    const crosses = (gap: number): boolean => tip(a, b, halfA, gap) + tip(b, a, halfB, gap) > gap
    if (!crosses(from)) return from
    let [low, high] = [from, from * 2]
    for (let i = 0; i < 24; i += 1) { const middle = (low + high) / 2; if (crosses(middle)) low = middle; else high = middle }
    return high
}

/* The least distance that a center allows: there, the fuller star just fills its lobe at the closest pass, or two swollen points just meet */
export const closestOf: (system: Orbiting, center: Center) => number = perSystem((system, center) => {
    const widths = widthsOf(system)
    const { bodies: all } = system
    if (center.shape === 'eight') return Math.max(...all.flatMap((one, i) => all.slice(i + 1).map((other) => clearOf(0.5 / lobeOf(1, 1), one, other, 0.5, 0.5, true))))
    const [a, b] = membersOf(system, center.id) as readonly [Member, Member]
    const reachOf = ({ id, bodies }: Member): number => {
        const inner = system.centers.find((each) => each.id === id)
        return inner ? spanOf(system, inner) : widths[bodies[0]!]! / 2 * swellOf(all[bodies[0]!]!)
    }
    const single = (one: Member, other: Member): number => (one.bodies.length > 1 ? 0 : widths[one.bodies[0]!]! / 2 / lobeOf(one.mass, other.mass))
    const gap = a.bodies.length + b.bodies.length > 2 ? 0.6 * Math.max(...all.map(swellOf)) ** 2 : 0.06
    const touch = Math.max(single(a, b), single(b, a), reachOf(a) + reachOf(b) + gap)
    const alone = a.bodies.length + b.bodies.length === 2
    return (alone ? clearOf(touch, all[a.bodies[0]!]!, all[b.bodies[0]!]!, widths[a.bodies[0]!]! / 2, widths[b.bodies[0]!]! / 2, all.length > 2) : touch) / (1 - center.eccentricity)
})
export const distanceOf = (system: Orbiting, center: Center): number => Math.max(closestOf(system, center), center.distance)
/* Whole laps of a close pair in one of the third star's, by Kepler's third law */
export const lapsFor = (inner: number, outer: number, innerMass: number, allMass: number): number => {
    const wider = outer / inner
    return Math.min(7, Math.max(2, Math.round(wider * Math.sqrt(wider) * Math.sqrt(innerMass / allMass))))
}
/* From a center to the far side of its farthest star, glow aside */
const spanOf = (system: Orbiting, center: Center): number => {
    const far = distanceOf(system, center) * (1 + center.eccentricity)
    const widths = widthsOf(system)
    const [a, b] = membersOf(system, center.id) as readonly [Member, Member]
    const share = shareOf(a, b)
    const half = ({ bodies }: Member): number => widths[bodies[0]!]! / 2 * swellOf(system.bodies[bodies[0]!]!)
    return Math.max(far * share + half(a), far * (1 - share) + half(b))
}

/* From a pair's first member to its second, in the plane: bearing in radians, and length over the semi-major axis */
const keplerAt = ({ eccentricity: e, swing, start, laps }: Center, phase: number): { readonly bearing: number, readonly length: number } => {
    const mean = wrap(laps * phase + start) * TAU
    let angle = mean + e * Math.sin(mean)
    for (let i = 0; i < 12; i += 1) angle -= (angle - e * Math.sin(angle) - mean) / (1 - e * Math.cos(angle))
    return { bearing: Math.atan2(Math.sqrt(1 - e * e) * Math.sin(angle), Math.cos(angle) - e) + swing * DEGREE, length: 1 - e * Math.cos(angle) }
}

/* In the plane: x across, y toward the viewer at Tip 0 */
type Flat = readonly [number, number]
const flatPlaces = (system: System, phase: number, turned = 0): readonly Flat[] => {
    const out: Flat[] = system.bodies.map(() => [0, 0])
    const put = (center: Center, [x, y]: Flat): void => {
        const long = distanceOf(system, center)
        const members = membersOf(system, center.id)
        const set = (member: Member, at: Flat): void => {
            const inner = system.centers.find(({ id }) => id === member.id)
            if (inner) put(inner, at)
            else out[member.bodies[0]!] = at
        }
        if (center.shape === 'eight') {
            members.forEach((member, i) => {
                const [across, up] = eightAt(wrap(phase + center.start + i / 3))
                set(member, [x + across * long / EIGHT_GAP, y + up * long / EIGHT_GAP])
            })
            return
        }
        const [a, b] = members as readonly [Member, Member]
        const { bearing, length } = keplerAt(center, phase)
        const [dx, dy] = [Math.sin(bearing) * length * long, Math.cos(bearing) * length * long]
        const share = shareOf(a, b)
        set(a, [x - dx * share, y - dy * share])
        set(b, [x + dx * (1 - share), y + dy * (1 - share)])
    }
    put(rootOf(system), [0, 0])
    const pivot = turned * DEGREE
    const [c, s] = [Math.cos(pivot), Math.sin(pivot)]
    return out.map(([x, y]) => [x * c + y * s, y * c - x * s])
}

export type Vector = readonly [number, number, number]
/* Mirrors starToLevel and levelToArt in ../star/prominences/parts.ts for a point on the equator */
export const planeToView = ({ tilt, tip }: Pick<Pose, 'tilt' | 'tip'>, [across, back]: Flat): Vector => {
    const [down, z] = [back * Math.sin(tip * DEGREE), back * Math.cos(tip * DEGREE)]
    const [c, s] = [Math.cos(-tilt * DEGREE), Math.sin(-tilt * DEGREE)]
    return [across * c + down * s, down * c - across * s, z]
}
export const axisOf = ({ tilt, tip }: Pick<Pose, 'tilt' | 'tip'>): Vector => {
    const [a, b] = [planeToView({ tilt, tip }, [1, 0]), planeToView({ tilt, tip }, [0, 1])]
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
export interface Place { readonly x: number, readonly y: number, readonly z: number }

export interface Tide {
    // Unit vector to the point, in the view's axes
    readonly toward: Vector
    // Radii over the mean one, or null for a star that nothing stretches
    readonly shape: Shape | null
    // Center to point, in the star's mean radii: 1 to about 1.37
    readonly length: number
}
const ROUND: Tide = { toward: [0, 0, 1], shape: null, length: 1 }

/* Blends the partners' shapes by pull squared, so the shape never jumps at a tie */
const blendOf = (shares: readonly (readonly [number, number])[], fill: number): Shape => {
    if (shares.length === 1) return shapeOf(shares[0]![0], fill)
    const all = shares.reduce((sum, [, share]) => sum + share, 0)
    // A share this small moves the outline by under 0.0001 radii
    const parts = shares.filter(([, share]) => share > all * 1e-4).map(([q, share]) => ({ shape: shapeOf(q, fill), share: share / all }))
    if (parts.length === 1) return parts[0]!.shape
    const mix = (cut: 'plane' | 'pole'): Float64Array => parts[0]!.shape[cut].map((_, i) => parts.reduce((sum, { shape, share }) => sum + shape[cut][i]! * share, 0))
    return { plane: mix('plane'), pole: mix('pole') }
}

export interface Layout {
    readonly places: readonly Place[]
    readonly tides: readonly Tide[]
    // Radians in the plane from each star to the one it pairs with
    readonly bearings: readonly number[]
}
export const layoutAt = (system: System, pose: Pose, phase: number): Layout => {
    const flats = flatPlaces(system, phase, pose.pivot)
    const widths = widthsOf(system)
    const { bodies } = system
    const gap = (i: number, j: number): number => Math.hypot(flats[j]![0] - flats[i]![0], flats[j]![1] - flats[i]![1])
    // By the list, not by distance, because a third star can pass closer than the mate
    const mates = bodies.map(({ circles }, i) => { const mate = bodies.findIndex((other, j) => j !== i && other.circles === circles); return mate < 0 ? Number(i === 0) : mate })
    const tides = bodies.map((body, i): Tide => {
        if (!pulls(body)) return ROUND
        // Pulls add as vectors, so a star turns smoothly from one partner to another
        const sum = [0, 0] as [number, number]
        const shares: [number, number][] = []
        bodies.forEach((other, j) => {
            if (i === j) return
            const away = gap(i, j)
            const pull = Math.min(1, widths[i]! / 2 / away / lobeOf(body.mass, other.mass)) ** 3
            sum[0] += (flats[j]![0] - flats[i]![0]) / away * pull
            sum[1] += (flats[j]![1] - flats[i]![1]) / away * pull
            shares.push([ratioOf(body.mass, other.mass), pull * pull])
        })
        const strength = Math.hypot(sum[0], sum[1])
        if (strength < 1e-6) return ROUND
        const shape = blendOf(shares, Math.min(1, Math.cbrt(strength)))
        return { toward: planeToView(pose, [sum[0] / strength, sum[1] / strength]), shape, length: shape.plane[0]! }
    })
    return {
        places: flats.map((flat) => { const [x, y, z] = planeToView(pose, flat); return { x, y, z } }), tides,
        bearings: mates.map((j, i) => Math.atan2(flats[j]![0] - flats[i]![0], flats[j]![1] - flats[i]![1])),
    }
}

/* At its closest pass, how much of its lobe a star fills, 0–1; 0 when it never stretches */
export const fillOf = (system: Orbiting, index: number): number => {
    const body = system.bodies[index]!
    if (!pulls(body)) return 0
    const center = system.centers.find(({ id }) => id === body.circles)!
    const half = widthsOf(system)[index]! / 2
    if (center.shape === 'eight') return half / distanceOf(system, center) / lobeOf(1, 1)
    const other = membersOf(system, center.id).find(({ id }) => id !== body.id)!
    if (other.bodies.length > 1) return 0
    return Math.min(1, half / (distanceOf(system, center) * (1 - center.eccentricity)) / lobeOf(body.mass, other.mass))
}
/* Gas from one body to another, 0–1. Never set in an eight, whose stars have no steady partner. */
export interface Spill { readonly donor: number, readonly receiver: number, readonly flow: number }
const SPILLS_FROM = 0.86
export const spillOf = (system: System): Spill | null => {
    if (system.stream === 0 || isEight(system)) return null
    const fills = system.bodies.map((_, i) => fillOf(system, i))
    const donor = fills.indexOf(Math.max(...fills))
    if (fills[donor] === 0) return null
    const receiver = system.bodies.findIndex(({ circles }, i) => i !== donor && circles === system.bodies[donor]!.circles)
    if (receiver < 0) return null
    // Twins touch point to point, with no gap for gas to cross
    const flow = system.stream ?? 0.65 * ease(SPILLS_FROM, 1, fills[donor]!) * ease(0.95, 0.75, fills[receiver]!)
    return flow > 0 ? { donor, receiver, flow } : null
}

/* Center to point at the closest pass, in the star's radii, without the pull of a third star; 1 in an eight, where every star pulls */
export const longestOf = (system: Orbiting, index: number): number => {
    const { circles, id, mass } = system.bodies[index]!
    const fill = isEight(system) ? 0 : fillOf(system, index)
    return fill ? shapeOf(ratioOf(mass, membersOf(system, circles).find((each) => each.id !== id)!.mass), fill).plane[0]! : 1
}

const LOCKS_FROM = 0.6
export const isLocked = (system: System, index: number): boolean =>
    system.bodies[index]!.choice.held.rotation === undefined && system.centers.find(({ id }) => id === system.bodies[index]!.circles)!.shape === 'pair' && fillOf(system, index) >= LOCKS_FROM

const SAMPLES = 360
// For a closest pass that falls between two samples
const SEEN = 0.98
// Laps in a loop, past which samples of the whole loop can all miss an orbit's far end
const FAST = 12
/* Phases that see every orbit all the way around */
export const phasesOf = ({ centers }: Pick<System, 'centers'>, count: number): readonly number[] =>
    [1, ...centers.map(({ laps }) => laps).filter((laps) => laps > FAST)].flatMap((laps) => Array.from({ length: count }, (_, n) => n / count / laps))
/* From the middle to each body at its farthest */
export const farthestOf = (system: System): readonly number[] => {
    const far = system.bodies.map(() => 0)
    const root = rootOf(system)
    if (isEight(system)) return far.map(() => distanceOf(system, root) / EIGHT_GAP * EIGHT_REACH)
    for (let n = 0; n < SAMPLES; n += 1) flatPlaces(system, n / SAMPLES).forEach(([x, y], i) => { far[i] = Math.max(far[i]!, Math.hypot(x, y)) })
    // A fast pair is sure to come near the sum of both orbits, so that bounds it
    for (const inner of system.centers) if (inner !== root && inner.laps > FAST) {
        const [a, b] = membersOf(system, root.id) as readonly [Member, Member]
        const [c, d] = membersOf(system, inner.id) as readonly [Member, Member]
        const reach = (center: Center, share: number): number => distanceOf(system, center) * (1 + center.eccentricity) * share
        const outer = reach(root, a.id === inner.id ? shareOf(a, b) : 1 - shareOf(a, b))
        for (const [member, share] of [[c, shareOf(c, d)], [d, 1 - shareOf(c, d)]] as const) for (const i of member.bodies) far[i] = Math.max(far[i]!, outer + reach(inner, share))
    }
    return far
}
/* The least distance between each two bodies, by body, then by partner */
export const nearestOf = (system: System): readonly (readonly number[])[] => {
    const near = system.bodies.map(() => system.bodies.map(() => Infinity))
    for (const phase of phasesOf(system, SAMPLES)) {
        const places = flatPlaces(system, phase)
        places.forEach(([x, y], i) => places.forEach(([a, b], j) => { if (i !== j) near[i]![j] = Math.min(near[i]![j]!, Math.hypot(x - a, y - b) * SEEN) }))
    }
    return near.map((row, i) => row.map((sampled, j) => {
        const [one, other] = [system.bodies[i]!, system.bodies[j]!]
        if (i === j || one.circles !== other.circles) return sampled
        const center = system.centers.find(({ id }) => id === one.circles)!
        // Two of one pair, or of an eight, have an exact answer, which samples can miss
        return distanceOf(system, center) * (1 - center.eccentricity)
    }))
}
/* Seconds in one loop of the live view */
export const secondsOf = (system: System): number => {
    const root = rootOf(system)
    return isEight(system) ? 24 : Math.round(12 * (distanceOf(system, root) / 1.5) ** 0.6 * 10) / 10 + (system.bodies.length > 2 ? 8 : 0)
}
