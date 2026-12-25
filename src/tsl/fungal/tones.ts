import { toHex, toLch } from '../oklch'
import { toward } from '../planets/fungalPalette'

/* Caps run light to edge; spots and stalk have three tones; gills run deep, resting, lit, and flash */
export const TONES = { cap: 0, spots: 15, stalk: 18, gills: 21 } as const
export const TONE_COUNT = 25
// Tones per kind
export const CAP_TONES = 5

const DUSK = 290

/* Shadows gain chroma, so a pale color never turns grey */
const ramp = (hex: string, fallback: number): string[] => {
    const [light, chroma, given] = toLch(hex)
    const hue = chroma < 0.02 ? fallback : given
    const rich = (share: number): number => Math.max(chroma * share, Math.min(chroma + 0.04, 0.1))
    return [
        toHex([Math.min(0.97, light + 0.15), chroma * 0.6, toward(hue, 95, 12)]), hex, toHex([light * 0.74, rich(0.92), toward(hue, DUSK, 10)]),
        toHex([light * 0.5, rich(0.68), toward(hue, DUSK, 24)]), toHex([light * 0.29, rich(0.42), toward(hue, DUSK, 34)]),
    ]
}

export const sproutTones = ([cap, second, third, spots, stalk]: readonly [string, string, string, string, string], glow: string): string[] => {
    const [light, chroma, hue] = toLch(glow)
    const tint = toLch(cap)[2]
    return [
        ...ramp(cap, tint), ...ramp(second, tint), ...ramp(third, tint), ...ramp(spots, tint).slice(1, 4), ...ramp(stalk, tint).slice(1, 4),
        ...([[light * 0.5, chroma * 0.65], [light * 0.76, chroma * 0.9], [light, chroma], [Math.min(0.97, light + 0.12), chroma * 0.6]] as const).map(([l, c]) => toHex([l, c, hue])),
    ]
}
