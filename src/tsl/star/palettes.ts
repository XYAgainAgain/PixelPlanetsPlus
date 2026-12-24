import { createRng, deriveSeed } from '../../rng'
import { toHex, toLch, type Lch } from '../oklch'

export type StarColors = readonly [string, string, string, string, string, string, string, string, string, string, string, string]
export interface Anchor {
    readonly kelvin: number
    readonly colors: StarColors
}
const at = (kelvin: number, surface: string, corona: string, prominence: string): Anchor =>
    ({ kelvin, colors: `${surface} ${corona} ${prominence}`.split(' ') as unknown as StarColors })

/* White-hot, bright, surface, shade, deep, vein, spot core | corona inner, middle, outer | prominence, deep */
const VIVID: readonly Anchor[] = [
    at(250, '#b8638f #7c3d74 #502a60 #331d4a #201437 #140d27 #0a0716', '#5d3070 #352358 #1c163c', '#8f6be0 #40308a'),
    at(600, '#f284bd #b84f94 #7d3478 #50245f #321948 #1f1134 #110a20', '#94407f #57296d #2e1c50', '#b87dff #5a3cac'),
    at(1000, '#ffa6cd #e4649f #ad4082 #742c69 #491e4f #2d1437 #190b21', '#d6548f #86337a #45235f', '#d28aff #7140bc'),
    at(1500, '#ffbda0 #fa7873 #cc445d #8e2c57 #5a1e49 #371436 #1d0a20', '#f5695f #ad3350 #582050', '#ff85c0 #9c327e'),
    at(2100, '#ffd896 #ff9853 #e5573a #aa3340 #6e2140 #421632 #210b1d', '#ff914c #ce4244 #6d224c', '#ff7596 #a42c62'),
    at(2700, '#ffe8ac #ffb260 #f8703d #ca4137 #882a40 #531b38 #2b1025', '#ffa250 #e24d3b #822549', '#ff6d6c #ae2b4b'),
    at(3400, '#fff2c4 #ffca76 #ff8f44 #e55530 #aa3338 #6b223a #39152e', '#ffb75a #f5603a #9a2b4e', '#ff6f58 #b83044'),
    at(4400, '#fffbe4 #ffe48e #ffb94a #f6862f #c9532c #873539 #47213b', '#ffd46e #ff863a #a03648', '#ff7f4c #c43d3c'),
    at(5770, '#ffffff #fff7be #ffe168 #ffbb36 #ee8329 #ae5035 #5d2c42', '#ffea90 #ffa73e #c44d3b', '#ff8b52 #d04b36'),
    at(6700, '#ffffff #fffbe0 #ffeec0 #ffd899 #e2b083 #aa8468 #5f5049', '#fff0ba #ffcb78 #bf8357', '#ffab70 #c96a40'),
    at(7600, '#ffffff #f8f5ea #e9e5d9 #cbccd0 #9ba4b8 #6b7899 #3d476a', '#fcf7ea #d3d5d4 #8693ac', '#f2e6d2 #b3ada0'),
    at(8050, '#ffffff #f3f4fd #dbe1f7 #b3bfe9 #8794d1 #5d69ad #394176', '#eef2fe #bcc7ee #7480b8', '#e9ebf6 #9fabda'),
    at(8600, '#ffffff #ecf3ff #cedefb #a2b8ef #7990d8 #5668b2 #353f76', '#deeafe #a6baf0 #5f72c2', '#dce8ff #8fa6eb'),
    at(10000, '#ffffff #e3efff #b8d5ff #85b2fa #618ae8 #4662c0 #2f3b7e', '#cbdfff #83aafb #475dc8', '#c5e4ff #6f99ec'),
    at(16000, '#ffffff #dcedff #a6ceff #6fa5ff #4b77f2 #394cc8 #28297f', '#b4d8ff #639aff #3b4dd2', '#b4d9ff #5983e8'),
    at(32000, '#ffffff #d6ebff #9ac5ff #7094ff #5c66f6 #4a43cb #2f2582', '#b9dfff #73a8ff #454ada', '#c6b6ff #7160e8'),
    at(50000, '#ffffff #dbe6ff #a8b8ff #8587ff #7054f6 #5635cc #351f83', '#c6d0ff #8f86ff #5a37d6', '#d9aaff #8a50e4'),
]

const WOLF_RAYET: readonly Anchor[] = [
    at(30000, '#ffffff #fbe3ff #e6b0fb #c07af0 #9149d2 #612a9b #361a5f', '#f6b2e6 #b85fce #632c98', '#e9a8ff #9c4bd2'),
    at(70000, '#ffffff #efe3ff #cdb0ff #a27aff #774bdf #4f2ea6 #2c1c63', '#dcaeff #9560ea #4f2fa8', '#ceaeff #7f55de'),
    at(200000, '#ffffff #deecff #b1c2ff #8489ff #6353ea #4331ae #251d66', '#aecdff #7480f4 #4434ac', '#a9d2ff #5180e6'),
]

const CARBON: readonly Anchor[] = [
    at(1800, '#ff8a55 #e14a2d #ba2832 #871b37 #591333 #350d28 #1b0819', '#d8452e #8c1d32 #561633', '#ff8a48 #b82c34'),
    at(2600, '#ffab68 #fb6c3c #e33a2c #ab1e2d #711435 #440e2c #22091d', '#ff6b3c #ad2535 #6e1a38', '#ff9f4e #ca353a'),
    at(3500, '#ffc182 #ff8c4a #f4582f #c42f2e #861d37 #521430 #2a0c21', '#ff8b49 #c93535 #82233f', '#ffb35c #d84338'),
]

const BABY: readonly Anchor[] = [
    at(2800, '#ffecc8 #ffbf88 #fa8058 #d14f4b #8f3249 #572243 #2e1633', '#ffac86 #cc5c66 #663a6c', '#ff7a80 #b4365a'),
    at(4000, '#fff7e6 #ffdca6 #ffac6c #f37752 #c2484a #81304c #442140', '#ffcda6 #e27f74 #80487c', '#ff7f8c #be3a5e'),
    at(5600, '#ffffff #fff2cc #ffd391 #ffa269 #e26a57 #a04659 #58304f', '#ffe2be #f29c80 #935a8c', '#ff8c94 #c84266'),
]

const TABLES = { vivid: VIVID, wolfRayet: WOLF_RAYET, carbon: CARBON, baby: BABY }
export type PaletteId = keyof typeof TABLES

// Chroma under this has no hue worth keeping
export const COLORLESS = 0.012
// Two colors both paler than this blend through white, because the way around the wheel tints them green
const PALE = 0.05
// Degrees; tan and slate are farther apart, and blend through near-grey because the wheel runs through pink
const OPPOSED = 85

const blendLch = (a: Lch, b: Lch, t: number): Lch => {
    const from = a[1] < COLORLESS ? b[2] : a[2]
    const to = b[1] < COLORLESS ? from : b[2]
    const turn = ((to - from + 540) % 360) - 180
    if ((a[1] < PALE && b[1] < PALE) || Math.abs(turn) > OPPOSED) {
        const part = (axis: (radians: number) => number): number => a[1] * axis(from * Math.PI / 180) * (1 - t) + b[1] * axis(to * Math.PI / 180) * t
        const [x, y] = [part(Math.cos), part(Math.sin)]
        return [a[0] + (b[0] - a[0]) * t, Math.hypot(x, y), (Math.atan2(y, x) * 180 / Math.PI + 360) % 360]
    }
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (from + turn * t + 360) % 360]
}

/* Coolest first */
export type ColorTable = readonly { readonly kelvin: number, readonly colors: readonly string[] }[]
const parsed = new Map<ColorTable, readonly { log: number, lch: readonly Lch[] }[]>()
const parse = (table: ColorTable) => {
    const known = parsed.get(table)
    if (known) return known
    const made = table.map(({ kelvin, colors }) => ({ log: Math.log(kelvin), lch: colors.map(toLch) }))
    parsed.set(table, made)
    return made
}

const lchAt = (table: ColorTable, kelvin: number): readonly Lch[] => {
    const rows = parse(table)
    const log = Math.log(kelvin)
    const next = rows.findIndex((row) => row.log >= log)
    if (next === 0) return rows[0]!.lch
    if (next < 0) return rows[rows.length - 1]!.lch
    const [low, high] = [rows[next - 1]!, rows[next]!]
    const t = (log - low.log) / (high.log - low.log)
    return low.lch.map((color, i) => blendLch(color, high.lch[i]!, t))
}

export const colorsAt = (table: ColorTable, kelvin: number): readonly string[] => lchAt(table, kelvin).map(toHex)

const toColors = (list: readonly Lch[]): StarColors => list.map(toHex) as unknown as StarColors

export const vividColors = (kelvin: number, table: PaletteId = 'vivid'): StarColors => toColors(lchAt(TABLES[table], kelvin))

/* From Mommyship's noise-common.tsl.js. Display values 0–1, for 1,000–40,000 K. */
const blackbodyRGB = (kelvin: number): [number, number, number] => {
    const t = Math.min(40000, Math.max(1000, kelvin)) / 100
    const red = t <= 66 ? 1 : 1.293 * (t - 60) ** -0.1332
    // The fit's green dips under its red just past 6,600 K, which reads as pink
    const green = t <= 66 ? 0.39 * Math.log(t) - 0.632 : Math.max(red, 1.13 * (t - 60) ** -0.0755)
    const blue = t >= 66 ? 1 : t <= 19 ? 0 : 0.543 * Math.log(t - 10) - 1.196
    return [red, green, blue].map((value) => Math.min(1, Math.max(0, value))) as [number, number, number]
}
const hexOf = (rgb: readonly number[]): string => `#${rgb.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`

// Temperature over the star's, lightness, and least chroma, white-hot to spot core
const TRUE_STEPS = [[1.12, 1, 0], [1.05, 0.965, 0], [1, 0.91, 0], [0.93, 0.81, 0.045], [0.82, 0.68, 0.075], [0.7, 0.52, 0.085], [0.58, 0.35, 0.07]] as const
const TRUE_CORONA = [[0.96, 0.84, 0.04], [0.82, 0.6, 0.075], [0.7, 0.36, 0.075]] as const
// Hydrogen's red line
const HYDROGEN = ['#ff6b7d', '#a32a48'] as const
// Kelvin where a glow fades from sight, and where it is at full brightness
const FAINT = 500
const BRIGHT = 2600
const DARKEST = 0.2
// Times the kelvin, because soot and molecules swallow blue light
const CARBON_REDDENING = 0.66
const DIM_FLOOR = '#653124 #4b2429 #351929 #27131f #190e1b #120a15 #0b0610 #492036 #301528 #1c0d1b #7d3a4a #431f30'.split(' ').map(toLch)
const DIM_UNTIL = 0.45
// Kelvin where shadows leave tan, and where they reach slate
const TAN_UNTIL = 6200
const SLATE_FROM = 7800
// Hues in degrees
const TAN = 66
const SLATE = 258

export const trueColors = (kelvin: number, table: PaletteId = 'vivid'): StarColors => {
    const seen = table === 'carbon' ? kelvin * CARBON_REDDENING : kelvin
    const glow = Math.min(1, Math.max(0, Math.log(kelvin / FAINT) / Math.log(BRIGHT / FAINT)))
    const light = DARKEST + (1 - DARKEST) * glow
    const past = Math.min(1, Math.max(0, Math.log(seen / TAN_UNTIL) / Math.log(SLATE_FROM / TAN_UNTIL)))
    const step = ([ratio, lightness, least]: readonly [number, number, number]): Lch => {
        const [bright, chroma, hue] = toLch(hexOf(blackbodyRGB(seen * ratio)))
        const shade = lightness * light * (0.35 * bright + 0.65)
        const pale = ratio > 1.1 ? 1 - 0.7 * past : 1
        const rich = Math.max(chroma * pale * (0.4 + 0.6 * light), least * light)
        // White light has no hue to darken along, so its shadows take one
        return least > 0 && past > 0 ? blendLch([shade, rich, seen * ratio > 5400 ? TAN : hue], [shade, least * 1.15, SLATE], past) : [shade, rich, hue]
    }
    const list = [
        ...TRUE_STEPS.map(step),
        ...TRUE_CORONA.map(step),
        ...HYDROGEN.map((color): Lch => { const [l, c, h] = toLch(color); return [l * (0.4 + 0.6 * light), c, h] }),
    ]
    return toColors(list.map((color, i) => blendLch(DIM_FLOOR[i]!, color, Math.min(1, glow / DIM_UNTIL))))
}

// Degrees; `shadow` is the darkest surface step
export interface Scheme {
    readonly name: string
    readonly hue: number
    readonly shadow: number
    readonly corona: number
    readonly prominence: number
}
export const SCHEMES: readonly Scheme[] = [
    { name: 'Jade', hue: 158, shadow: 222, corona: 172, prominence: 78 },
    { name: 'Lime', hue: 122, shadow: 178, corona: 132, prominence: 348 },
    { name: 'Teal', hue: 196, shadow: 288, corona: 205, prominence: 28 },
    { name: 'Bubblegum', hue: 356, shadow: 292, corona: 338, prominence: 205 },
    { name: 'Orchid', hue: 328, shadow: 268, corona: 305, prominence: 92 },
    { name: 'Ultraviolet', hue: 300, shadow: 262, corona: 335, prominence: 162 },
]
// White-hot to spot core
const CHROMA = [0.03, 0.085, 0.155, 0.185, 0.18, 0.145, 0.095] as const

export const impossibleColors = (base: StarColors, scheme: Scheme): StarColors => {
    const lch = base.map(toLch)
    const span = ((scheme.shadow - scheme.hue + 540) % 360) - 180
    const surface = CHROMA.map((chroma, i): Lch => {
        const [light] = lch[i]!
        // Greens and teals look brighter than gold at the same step, so the middle drops
        const held = i === 0 ? light : light - 0.05 * Math.sin(Math.PI * Math.min(1, i / 5))
        return [held, chroma, (scheme.hue + span * (i / 6) ** 1.6 + 360) % 360]
    })
    const corona = [0.1, 0.17, 0.17].map((chroma, i): Lch => [lch[7 + i]![0] - 0.02 * i, chroma, (scheme.corona + span * 0.22 * i + 360) % 360])
    const prominence = [0.19, 0.18].map((chroma, i): Lch => [Math.max(lch[10 + i]![0], i ? 0.54 : 0.8), chroma, (scheme.prominence - 14 * i + 360) % 360])
    return toColors([...surface, ...corona, ...prominence])
}

export const seededScheme = (seed: number): Scheme => {
    const rng = createRng(deriveSeed(seed, 53))
    const base = SCHEMES[Math.floor(rng.next() * SCHEMES.length)]!
    const shift = (rng.next() - 0.5) * 20
    return { name: base.name, hue: base.hue + shift, shadow: base.shadow + shift, corona: base.corona + shift, prominence: base.prominence + (rng.next() - 0.5) * 30 }
}
