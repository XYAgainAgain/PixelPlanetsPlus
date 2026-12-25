/* Free of three.js, so link code can read it. */
import { createRng, deriveSeed } from '../../rng'
import type { AshSettings } from '../ashSpec'

// Live units per turn; must divide the live wrap of 1,000
export const FUNGAL_SPAN = 40

export interface FungalSeed {
    readonly cover: number
    readonly veinScale: number
    readonly warp: number
    readonly relief: number
    readonly pool: number
    readonly pulseRings: number
    readonly pulseLaps: number
}

export const seededFungal = (seed: number): FungalSeed => {
    const { next } = createRng(deriveSeed(seed, 98))
    const between = (low: number, high: number): number => low + next() * (high - low)
    return {
        cover: between(0.4, 0.7), veinScale: between(3.6, 6.2), warp: between(0.3, 0.5), relief: between(0.6, 1),
        pool: between(0.43, 0.58), pulseRings: between(1.3, 3), pulseLaps: Math.round(between(6, 12)),
    }
}

/* 32 bits for the shader and the planting */
export const groundSeed = (seed: number): number => seed < 2 ** 32 ? seed : deriveSeed(seed, 96)

// In the order links count them
export const GROWTHS = ['mixed', 'meadow', 'groves'] as const
export const CAP_KINDS = ['toadstool', 'parasol', 'bonnet', 'hat', 'trumpet', 'puffball', 'enoki', 'cup', 'morel', 'coral'] as const
export const GROUND_LOOKS = ['loam', 'pores', 'gills', 'folds', 'slime', 'blisters'] as const
export type Growth = typeof GROWTHS[number]
export type CapKind = typeof CAP_KINDS[number]
export type GroundLook = typeof GROUND_LOOKS[number]
export const MOST_KINDS = 3
export interface Flora {
    /* 0–1 */
    readonly caps: number
    /* 1–3, each once */
    readonly kinds: readonly CapKind[]
    /* Multiplies every cap */
    readonly size: number
    readonly growth: Growth
    /* Multiplies the veins' width */
    readonly thickness: number
    readonly ground: GroundLook
    /* 0–1, seen while the atmosphere is on */
    readonly haze: number
}
export const THICKNESS_LIMITS = [0.5, 4] as const
export const SIZE_LIMITS = [0.25, 1.5] as const
// Planet widths a sprout can pass the disc by, measured over 40 worlds each at 14–1,024 Pixels
const SPROUT_REACH: Readonly<Record<Growth, number>> = { mixed: 0.2, meadow: 0.16, groves: 0.205 }
// Few Pixels widen small caps this far
const LEAST_REACH = 0.12

// Look-alikes, so a seed never grows both
const TWINS: readonly (readonly [CapKind, CapKind])[] = [['toadstool', 'parasol'], ['bonnet', 'hat'], ['trumpet', 'cup'], ['puffball', 'morel'], ['enoki', 'coral']]
const seededKinds = (seed: number): readonly CapKind[] => {
    const { next } = createRng(deriveSeed(seed, 221))
    const rolled = next()
    const pairs = [...TWINS]
    return Array.from({ length: rolled < 0.15 ? 1 : rolled < 0.55 ? 2 : 3 }, () => pairs.splice(Math.floor(next() * pairs.length), 1)[0]![next() < 0.5 ? 0 : 1])
}

// Shares of all seeds, in order
const GROUND_ODDS: Readonly<Record<GroundLook, number>> = { loam: 0.1, pores: 0.2, gills: 0.15, folds: 0.15, slime: 0.2, blisters: 0.2 }
/* `roll` is 0–1 */
const groundAt = (roll: number): GroundLook => GROUND_LOOKS.find((look) => (roll -= GROUND_ODDS[look]) < 0) ?? 'blisters'

/* In hundredths */
export const seededFlora = (seed: number): Flora => {
    const { next } = createRng(deriveSeed(seed, 73))
    const kind = next()
    const caps = kind < 0.125 ? 0 : Math.round(kind < 0.225 ? 10 + 15 * next() : 65 + 35 * next()) / 100
    const grown = next()
    const { next: soil } = createRng(deriveSeed(seed, 201))
    return {
        caps, kinds: seededKinds(seed), size: 1,
        growth: grown < 0.2 ? 'meadow' : grown < 0.4 ? 'groves' : 'mixed', thickness: Math.round(80 + 100 * next() * next()) / 100,
        ground: groundAt(soil()), haze: soil() < 0.6 ? 0 : Math.round(15 + 70 * soil() ** 2) / 100,
    }
}

export const floraOf = (seed: number, knobs?: { readonly flora?: Partial<Flora> }): Flora => ({ ...seededFlora(seed), ...knobs?.flora })

/* Only what differs from the seed's */
export const floraKnob = (seed: number, flora: Flora): Partial<Flora> | undefined => {
    const standing = seededFlora(seed)
    const changed = (Object.keys(standing) as (keyof Flora)[]).filter((key) => String(flora[key]) !== String(standing[key]))
    return changed.length ? Object.fromEntries(changed.map((key) => [key, flora[key]])) : undefined
}

/* Planet widths. The spores' share was measured over 14 worlds of each Growth. */
export const sproutReach = ({ caps, growth, size }: Flora, { on, height }: AshSettings): number =>
    caps > 0 ? Math.max(LEAST_REACH, SPROUT_REACH[growth] * size) + (on ? 0.07 + 0.24 * height : 0) : 0
