/* Free of three.js, so link code can read it. */
import { createRng, deriveSeed } from '../../rng'
import { toHex, toLch, type Lch } from '../oklch'

export const STEPS = 3
/* Rows of lit, middle, and dark, then single colors from `glow` on */
export const SLOTS = { ground: 0, main: 3, tint: 6, pool: 12, vein: 15, glow: 18, afterglow: 19, ember: 20, mirror: 21, sheen: 22, cap: 23, second: 24, third: 25, spots: 26, stalk: 27 } as const
export const GROUND_COLORS = SLOTS.cap

export const SLOT_NAMES = [
    'Low Ground', 'Low Ground Shade', 'Low Ground Dark', 'Main Ground', 'Main Ground Shade', 'Main Ground Dark',
    'Tinted Ground', 'Tinted Ground Shade', 'Tinted Ground Dark', 'Splotch', 'Splotch Shade', 'Splotch Dark',
    'Pool Lip', 'Pool', 'Deep Pool', 'Vein', 'Vein Shade', 'Night Vein',
    'Glow', 'Afterglow', 'Fading Glow', 'Mirror', 'Wet Sheen',
    'Cap', 'Second Cap', 'Third Cap', 'Spots', 'Stalk',
] as const

interface Mood {
    readonly grounds: readonly [Lch, Lch, Lch, Lch]
    readonly glow: number
    readonly vein?: Lch
}
const deep = (glow: number, low: number, main: number, tint: number, splotch: number, chroma: number, light: number): Mood => ({
    grounds: [[light * 0.86, chroma, low], [light, chroma, main], [light * 1.14, chroma * 0.95, tint], [light * 1.26, chroma * 1.15, splotch]], glow,
})
const [TEAL, LIME, AMBER] = [185, 128, 72]
// In dealing order: neighboring seeds get neighbors, which here share neither ground nor glow
const MOODS: readonly Mood[] = [
    deep(TEAL, 340, 25, 60, 300, 0.12, 0.54),
    deep(LIME, 265, 228, 185, 40, 0.09, 0.5),
    deep(AMBER, 350, 25, 65, 310, 0.115, 0.47),
    // Bright moss
    { grounds: [[0.63, 0.12, 165], [0.74, 0.16, 132], [0.76, 0.12, 108], [0.7, 0.14, 45]], glow: 170, vein: [0.46, 0.13, 38] },
    deep(LIME, 35, 75, 25, 285, 0.075, 0.46),
    deep(AMBER, 250, 205, 165, 10, 0.08, 0.5),
    deep(TEAL, 285, 325, 10, 60, 0.12, 0.47),
    // Lilac
    { grounds: [[0.62, 0.11, 285], [0.75, 0.095, 312], [0.79, 0.085, 350], [0.72, 0.13, 60]], glow: 115, vein: [0.42, 0.14, 278] },
    deep(AMBER, 262, 290, 335, 190, 0.13, 0.46),
    deep(TEAL, 15, 55, 100, 335, 0.08, 0.48),
    deep(LIME, 300, 265, 220, 350, 0.14, 0.46),
    // Coral reef
    { grounds: [[0.64, 0.11, 215], [0.78, 0.085, 78], [0.7, 0.15, 38], [0.66, 0.18, 10]], glow: 182, vein: [0.96, 0.03, 60] },
    deep(LIME, 275, 308, 350, 60, 0.14, 0.48),
    deep(AMBER, 195, 155, 110, 20, 0.09, 0.48),
    deep(TEAL, 245, 278, 325, 25, 0.13, 0.46),
    // Petri dish
    { grounds: [[0.72, 0.065, 185], [0.84, 0.045, 92], [0.78, 0.085, 62], [0.68, 0.14, 15]], glow: 55, vein: [0.45, 0.13, 290] },
]

export const toward = (hue: number, goal: number, degrees: number): number => {
    const way = (goal - hue + 540) % 360 - 180
    return hue + Math.sign(way) * Math.min(Math.abs(way), degrees)
}

const dusk = (hue: number, degrees: number): number => toward(hue, 275, degrees)
// Every ground falls to nearly the same night
const ramp = ([light, chroma, hue]: Lch): string[] => [
    toHex([light, chroma, hue]), toHex([light * 0.76, chroma * 0.98, dusk(hue, 12)]), toHex([light * 0.17 + 0.15, Math.max(chroma * 0.7, 0.05), dusk(hue, 24)]),
]

const groundPalette = (seed: number): string[] => {
    const { next } = createRng(deriveSeed(seed, 97))
    const wide = (reach: number): number => (next() * 2 - 1) * reach
    const count = MOODS.length
    // Later rounds start elsewhere in the deal
    const { grounds, glow: center, vein } = MOODS[(seed + Math.floor(seed / count) * 6) % count]!
    const [turn, lift, rich, glow] = [wide(14), wide(0.03), 1 + wide(0.15), center + wide(14)]
    const [low, main, tint, splotch] = grounds.map(([light, chroma, hue]): Lch => [light + lift, chroma * rich, hue + turn]) as [Lch, Lch, Lch, Lch]
    const pale: Lch = [0.86, 0.055, glow]
    const [light, chroma, hue] = vein ?? pale
    return [
        ...[low, main, tint, splotch].flatMap(ramp),
        ...[[0.42, 0.085], [0.25, 0.06], [0.155, 0.04]].map(([l, c]) => toHex([l!, c!, dusk(glow, 45)])),
        toHex([light, chroma, hue]), toHex([light * 0.8, chroma * 1.25, vein ? dusk(hue, 14) : glow]), toHex([0.33, 0.07, dusk(glow, 30)]),
        toHex([0.95, 0.1, glow]), toHex([0.82, 0.18, glow]),
        toHex([0.56, 0.13, dusk(glow, 14)]), toHex([0.7, 0.13, dusk(glow, 12)]),
        toHex([0.94, 0.045, main[2]]),
    ]
}

// [OKLCH hue, lightness lift]: red, orange, gold, teal, azure, violet, and pink
const HUES = [[27, 0], [52, 0.05], [82, 0.12], [178, 0.06], [238, 0], [305, 0], [352, 0]] as const

const apart = (a: number, b: number): number => Math.abs((a - b + 540) % 360 - 180)
// Whole degrees, so no browser's last bit can pick another color
const hueOf = (hex: string): number => Math.round(toLch(hex)[2])

const sproutPalette = (seed: number, colors: readonly string[]): string[] => {
    const { next } = createRng(deriveSeed(seed, 72))
    const [ground, light] = [hueOf(colors[SLOTS.main]!), hueOf(colors[SLOTS.afterglow]!)]
    const minor = [colors[SLOTS.ground]!, colors[SLOTS.tint]!].map(hueOf)
    const clear = (hue: number): number => Math.min(apart(hue, ground), apart(hue, light) + 10, ...minor.map((other) => apart(hue, other) + 35))
    // Toadstool reds get a head start
    const charm = (hue: number): number => clear(hue) + Math.max(0, 25 - apart(hue, 20) * 0.35)
    const ranked = [...HUES].sort(([a], [b]) => charm(b) - charm(a))
    const picks = ranked.filter(([hue], i) => i === 0 || i < 3 && clear(hue) > 60)
    const [base, lift] = picks[Math.floor(next() * picks.length)]!
    const hue = base + Math.round(next() * 10) - 5
    const near = [hue + 60, hue - 60].sort((a, b) => clear(b) - clear(a))[0]!
    const lonely = (at: number): number => Math.min(apart(at, hue), apart(at, near), clear(at) + 15)
    // Far around the wheel from both, and clear of the ground
    const far = [...HUES].sort(([a], [b]) => lonely(b) - lonely(a))[0]!
    const beside = (at: number): string => toHex([0.66 + 0.1 * Math.max(0, 1 - apart(at, 100) / 80), 0.19, at])
    const bold = toHex([0.68 + lift, 0.205, hue])
    const cream = toHex([0.95, 0.05, toward(hue, 75, 140)])
    const pale = next() < 1 / 6 && toLch(colors[SLOTS.main]!)[0] < 0.7
    return [
        pale ? toHex([0.9, 0.06, 80]) : bold, beside(near), toHex([0.72 + far[1], 0.17, far[0]]),
        pale ? bold : cream, toHex([0.89, 0.06, toward(hue, 70, 140)]),
    ]
}

export const fungalPalette = (seed: number): string[] => {
    const ground = groundPalette(seed)
    return [...ground, ...sproutPalette(seed, ground)]
}
