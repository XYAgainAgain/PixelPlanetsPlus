import { toHex, toLch } from '../oklch'
import { COLORLESS, colorsAt, impossibleColors, seededScheme, trueColors, type ColorTable, type StarColors } from '../star/palettes'

/* Slots 0–9 match the Star's, for its glow and True Color */
export const SLOTS = [
    'White-hot', 'Bright', 'Surface', 'Shade', 'Deep', 'Dark', 'Scar', 'Glow inner', 'Glow middle', 'Glow outer', 'Crack', 'Second face', 'Field', 'Spark',
] as const
export type SlotName = typeof SLOTS[number]
export const slot = (name: SlotName): number => SLOTS.indexOf(name)
export type DeadColors = readonly string[]
// Surface steps before the scar
export const RAMP = 6

const at = (kelvin: number, ramp: string, glow: string, crack: string, second: string, field: string) => ({ kelvin, colors: `${ramp} ${glow} ${crack} ${second} ${field}`.split(' ') })
const TABLES = {
    whiteDwarf: [
        at(3500, '#fff0c0 #ffc46e #ff9142 #e65a34 #a83a3c #64263f #2c1430', '#ffb45c #e0583c #7c2a4c', '#a8f4e4', '#ff6f8e', '#e0583c #ffe9a8'),
        at(6000, '#fffdf0 #ffefb0 #ffd262 #f2a23c #b96a3c #70413f #301c34', '#ffe08a #f09a48 #8a4250', '#aef2ea', '#ff947c', '#f09a48 #fff3b8'),
        at(7700, '#ffffff #fff8dc #ffe8ae #f7bd94 #c97f9c #7a4a82 #2f2048', '#fff0c4 #f2ac9c #7e4e98', '#ffe6b4', '#ff9c80', '#f2ac9c #fffbe4'),
        at(10_000, '#ffffff #fffdf2 #f9f0dc #c8c9f2 #8e93de #5a5cae #28285c', '#fff8e6 #b4b8f2 #5a5cb8', '#ffe29c', '#ffb48c', '#b4b8f2 #ffffff'),
        at(20_000, '#ffffff #eef6ff #cfe4ff #9dc2f8 #6a90de #4459a6 #1f2657', '#dcecff #8fb6fa #4560bc', '#ffe29a', '#ffb8a4', '#8fb6fa #ffffff'),
        at(50_000, '#ffffff #e2f1ff #b0d6ff #78a8ff #5278ee #3a48b4 #1d1f5c', '#c4e0ff #72a4ff #3c50cc', '#ffdc88', '#f2a8ee', '#72a4ff #ffffff'),
        at(150_000, '#ffffff #e0e8ff #b4c4ff #8c94ff #6c62f4 #4a3cbc #251d62', '#ccd6ff #8e8cff #5240d0', '#ffd88a', '#ffb0e8', '#8e8cff #ffffff'),
    ],
    xRay: [
        at(200_000, '#f4fffd #b4fbee #56e2dc #22a9c0 #1c6c98 #1c3f6c #101f42', '#8cf4ea #2aa6c2 #1b4a80', '#fff0a0', '#ff9fd0', '#7cb8ff #f0fff4'),
        at(450_000, '#f6fcff #bfe6ff #6cb8ff #3a7ef4 #2f50c4 #263080 #14184a', '#a4d8ff #4488f4 #2a3ca4', '#ffe89a', '#ffa4c8', '#52e4e0 #f0ffe8'),
        at(1_000_000, '#fdf8ff #e0ccff #b08cff #8458f2 #5f36c0 #3f2280 #1e1248', '#d0b4ff #8a5cf4 #4a2ca4', '#8cfff0', '#ffa0b8', '#58f0d4 #f0ffec'),
        at(2_200_000, '#fff8ff #ffc8fa #f886ea #d04cd0 #9430a8 #5c2078 #2a1046', '#ffaaf4 #d050d4 #6c2a9a', '#9cf4ff', '#ffb48c', '#64e0ff #f0ffff'),
        at(4_700_000, '#fffafc #ffd4e8 #ff94c4 #f4569c #b83488 #742068 #34103e', '#ffb8dc #f45aa4 #8a2880', '#ffe28a', '#ffc07c', '#7cc4ff #f4fbff'),
        at(10_000_000, '#ffffff #fff0f6 #ffcadf #ff96bc #e45c9c #9c3480 #44144a', '#ffe0ee #ff88b8 #b03c94', '#fff0a0', '#ffd890', '#8c7cff #f4f0ff'),
    ],
} as const satisfies Record<string, ColorTable>
export type TableId = keyof typeof TABLES

export const deadColors = (kelvin: number, table: TableId, mode: 'vivid' | 'true' | 'impossible', seed: number): DeadColors => {
    if (mode === 'true') {
        const seen = trueColors(kelvin)
        return [...seen.slice(0, 10), seen[1], seen[2], seen[2], seen[0]] as DeadColors
    }
    const base = colorsAt(TABLES[table], kelvin)
    if (mode === 'vivid') return base
    const wild = impossibleColors(base.slice(0, 12) as unknown as StarColors, seededScheme(seed))
    // Mirrored in ../../paletteSystem.ts
    return [...wild, wild[11], wild[10]]
}

const shaded = (hex: string, light: number): string => { const [l, c, h] = toLch(hex); return toHex([l * light, c, h]) }
export const strokeColors = (colors: DeadColors): DeadColors => {
    const field = colors[slot('Field')]!
    return [colors[0]!, field, shaded(field, 0.8), shaded(field, 0.6), colors[slot('Spark')]!]
}

const FACE_CHROMA = [0.25, 0.8, 1, 1.15, 1.1, 0.8] as const
export const faceRamp = (colors: DeadColors): DeadColors => {
    const [level, chroma, hue] = toLch(colors[slot('Second face')]!)
    const dim = Math.min(0.97, Math.max(0.35, level / 0.8))
    const surface = toLch(colors[slot('Surface')]!)
    return FACE_CHROMA.map((share, i) => {
        const [light, , own] = toLch(colors[i]!)
        const drift = surface[1] < COLORLESS ? 0 : ((own - surface[2] + 540) % 360) - 180
        return toHex([light * dim, chroma * share, (hue + Math.max(-30, Math.min(30, drift * 0.5)) + 360) % 360])
    })
}
