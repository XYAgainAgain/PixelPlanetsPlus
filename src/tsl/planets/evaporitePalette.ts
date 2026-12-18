import { Color } from '../../palette'
import { createRng, deriveSeed } from '../../rng'

type Ramp = readonly string[]

// Sunlit, shaded, and night salt
const SALTS: readonly Ramp[] = [
    ['#fff4e0', '#d9c3b4', '#6f5f7d'],
    ['#ffeee6', '#e0b8b4', '#75587a'],
    ['#f3f1e2', '#c0bab4', '#5a5c74'],
    ['#fff6cf', '#dcc594', '#725c68'],
]
// Lit edge, two strata, cliff, and night
const LANDS: readonly Ramp[] = [
    ['#f6b67c', '#cf7648', '#a84f3c', '#6b2d38', '#3a2036'],
    ['#f5d283', '#cc9549', '#a87339', '#654230', '#33263a'],
    ['#dfb0a4', '#b27c86', '#8c5c74', '#573c5c', '#2d2543'],
    ['#d9b593', '#a37b5d', '#80593f', '#4c3539', '#292032'],
    ['#e0d9a2', '#a29c64', '#6f7048', '#454a45', '#262a3b'],
]
// Damp salt, then shallow, middle, and deep
const BRINES = {
    teal: ['#c8ebd6', '#86ead0', '#2aa9a4', '#17596f'],
    acid: ['#e6eda6', '#d9ee55', '#86bf31', '#2d6a3d'],
    sulfur: ['#fae49a', '#ffe45a', '#eea12c', '#a9531f'],
    tar: ['#c9c9cc', '#6d7688', '#373c52', '#181a29'],
    pink: ['#fbcfcd', '#ffa3b4', '#e4547f', '#8d2661'],
    blue: ['#c6deea', '#84d6f3', '#2f86d1', '#203f8d'],
    rust: ['#f3c1a0', '#ff9c58', '#d6492f', '#7c1e31'],
} as const satisfies Record<string, Ramp>
type Brine = keyof typeof BRINES
const PAIRS: readonly (readonly [Brine, Brine])[] = [
    ['pink', 'teal'], ['teal', 'pink'], ['acid', 'rust'], ['sulfur', 'teal'], ['pink', 'blue'], ['blue', 'sulfur'],
    ['rust', 'acid'], ['teal', 'acid'], ['rust', 'teal'], ['pink', 'sulfur'], ['acid', 'tar'], ['blue', 'pink'],
]

const range = (rng: () => number, low: number, high: number): number => low + rng() * (high - low)
const pick = <T>(rng: () => number, from: readonly T[]): T => from[Math.floor(rng() * from.length)]!

const blend = (from: string, to: string, share: number): string => {
    const [a, b] = [Color.fromHex(from), Color.fromHex(to)]
    return new Color(a.r + (b.r - a.r) * share, a.g + (b.g - a.g) * share, a.b + (b.b - a.b) * share).toHex()
}

const compose = (salt: Ramp, land: Ramp, first: Ramp, second: Ramp): string[] => [
    ...salt, ...[first, second].flatMap(([damp]) => [damp!, Color.fromHex(damp!).darkened(0.2).toHex()]),
    Color.fromHex(salt[1]!).darkened(0.04).toHex(), Color.fromHex(salt[1]!).darkened(0.18).toHex(),
    ...land, blend(salt[1]!, first[2]!, 0.35), blend(salt[1]!, second[2]!, 0.35), blend(salt[1]!, salt[2]!, 0.5),
    salt[0]!, ...first.slice(1), ...second.slice(1), Color.fromHex(land[4]!).darkened(0.15).toHex(),
]

const draw = (rng: () => number): string[] => {
    const [first, second] = pick(rng, PAIRS)
    return compose(pick(rng, SALTS), pick(rng, LANDS), BRINES[first], BRINES[second])
}

/* The colors a seed starts with, in the order of the layers' palette slots. */
export const evaporitePalette = (seed: number): Color[] => draw(createRng(deriveSeed(seed, 23)).next).map(Color.fromHex)

/* For the Random button: the same ramps with the land and each brine turned to new hues. */
export const randomEvaporitePalette = (rng: () => number): Color[] => {
    const turn = (ramp: Ramp, by: number): Ramp => ramp.map((hex) => {
        const color = Color.fromHex(hex)
        color.h = ((color.h + by) % 1 + 1) % 1
        return color.toHex()
    })
    const [first, second] = pick(rng, PAIRS)
    // The two brines stay at least 100° apart.
    const hue = rng()
    const apart = range(rng, 0.28, 0.72)
    const to = (ramp: Ramp, wanted: number): Ramp => turn(ramp, wanted - Color.fromHex(ramp[2]!).h)
    return compose(pick(rng, SALTS), turn(pick(rng, LANDS), rng()), to(BRINES[first], hue), to(BRINES[second], hue + apart))
        .map(Color.fromHex)
}
