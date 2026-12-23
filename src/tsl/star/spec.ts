/* Free of three.js, so the link codec can share it. */
import { createRng, deriveSeed } from '../../rng'
import { GIANTS as GIANT_ROWS, KINDS as REAL_KINDS, MAIN_SEQUENCE, classOf, kelvinOf, type LuminosityClass } from './classes'
import { impossibleColors, seededScheme, trueColors, vividColors, type PaletteId, type StarColors } from './palettes'
import type { LookId } from './looks/spec'
import { hundredths, wholeDegrees } from '../settings'
import { tipWithDisk, type DiskLookId } from '../disk/spec'

/* Hottest first within each part: surface, corona, prominence */
export const SLOTS = [
    'White-hot', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein', 'Spot core', 'Corona inner', 'Corona middle', 'Corona outer', 'Prominence', 'Prominence deep',
] as const
export const CORONAS = ['Glow', 'Streamers', 'Bubbly', 'Wind', 'Soot', 'Envelope'] as const
export type CoronaStyle = typeof CORONAS[number]
/* Star radii above the edge; pulse and sway never pass it */
export const coronaReach = (_style: CoronaStyle, { reach }: Pick<StarKnobs, 'reach'>): number => reach

/* A null first look follows the kind */
export interface LookChoice<Id extends string = LookId> {
    readonly first: Id | null
    readonly second: Id | null
    readonly mix: number
}
export const MIX_RANGE = [0, 1, 0.01] as const

export type KindId = 'normal' | 'brownDwarf' | 'wolfRayet' | 'carbon' | 'baby' | 'fastSpinner'
export type KindChoice = 'seeded' | KindId

export interface StarKnobs {
    // Feature size: divides the class's cell count
    readonly scale: number
    readonly detail: number
    readonly cover: number
    readonly threads: number
    readonly contrast: number
    readonly patches: number
    readonly limb: number
    readonly warmth: number
    readonly hatch: number
    readonly outline: number
    // Pole-to-pole over equator width
    readonly squash: number
    readonly poles: number
    // Star radii above the edge
    readonly reach: number
    readonly strength: number
    readonly activity: number
    readonly flares: number
    // Turns a minute; negative runs backward
    readonly rotation: number
    // Cycles a minute
    readonly churn: number
    readonly pulse: number
}
export type KnobId = keyof StarKnobs

export type Group = 'surface' | 'corona' | 'motion'
export interface KnobInfo {
    readonly label: string
    readonly group: Group
    // Links store held values in this step
    readonly range: readonly [number, number, number]
}
const knob = (label: string, group: Group, range: readonly [number, number, number]): KnobInfo => ({ label, group, range })
export const KNOBS: Readonly<Record<KnobId, KnobInfo>> = {
    scale: knob('Scale', 'surface', [0.33, 3, 0.01]),
    detail: knob('Detail', 'surface', [-2, 3, 1]),
    cover: knob('Cover', 'surface', [0, 1, 0.01]),
    threads: knob('Threads', 'surface', [-1, 1, 0.01]),
    contrast: knob('Contrast', 'surface', [0, 1.4, 0.01]),
    patches: knob('Patches', 'surface', [0, 1, 0.01]),
    limb: knob('Edge Shade', 'surface', [0, 1, 0.01]),
    warmth: knob('Heat', 'surface', [-0.5, 0.5, 0.01]),
    hatch: knob('Dither Width', 'surface', [0, 1, 0.01]),
    outline: knob('Outline', 'surface', [0, 0.3, 0.005]),
    squash: knob('Roundness', 'surface', [0.5, 1, 0.01]),
    poles: knob('Hot Poles', 'surface', [0, 1.5, 0.01]),
    reach: knob('Reach', 'corona', [0.05, 2, 0.01]),
    strength: knob('Strength', 'corona', [0, 1, 0.01]),
    activity: knob('Activity', 'corona', [0, 1, 0.01]),
    flares: knob('Flare Size', 'corona', [0.35, 3, 0.05]),
    rotation: knob('Rotation', 'motion', [-8, 8, 0.1]),
    churn: knob('Churn', 'motion', [0, 12, 0.1]),
    pulse: knob('Pulse', 'motion', [0, 1, 0.01]),
}
export const KNOB_IDS = Object.keys(KNOBS) as KnobId[]

export const LUMINOSITY_RANGE = [0, 1, 0.01] as const
export const LUMINOSITY_CLASSES = [['V', 0], ['IV', 0.2], ['III', 0.4], ['II', 0.6], ['Ib', 0.8], ['Ia', 1]] as const satisfies readonly (readonly [LuminosityClass, number])[]
export const luminosityClassAt = (luminosity: number): LuminosityClass =>
    LUMINOSITY_CLASSES[Math.min(LUMINOSITY_CLASSES.length - 1, Math.max(0, Math.round(luminosity * (LUMINOSITY_CLASSES.length - 1))))]![0]

interface Traits extends StarKnobs {
    readonly cells: number
    // Least heat of the edge shade; a seventh is one palette step
    readonly floor: number
    // Multiplies the spot sizes from spots.ts
    readonly marks: number
}
const BASE: Traits = {
    cells: 4, floor: 0.2, marks: 1, scale: 1, detail: 0, cover: 0.2, threads: -0.6, contrast: 0.6, patches: 0.5, limb: 0.31, warmth: 0, hatch: 0.5, outline: 0, squash: 1, poles: 0,
    reach: 0.35, strength: 0.6, activity: 0.3, flares: 1, rotation: 1.5, churn: 4, pulse: 0,
}
type Row = Partial<Traits> & { readonly kelvin: number }

const DWARFS: readonly Row[] = [
    { kelvin: 2300, cells: 4, marks: 1.2, cover: 0.38, threads: -0.9, contrast: 0.78, patches: 0.75, limb: 0.35, warmth: -0.04, outline: 0.025, reach: 0.34, strength: 0.4, activity: 0.62, flares: 0.4, rotation: 2.6, churn: 5 },
    { kelvin: 3300, cells: 4.5, marks: 1.15, cover: 0.36, threads: -0.8, contrast: 0.74, patches: 0.72, limb: 0.32, warmth: -0.03, outline: 0.02, reach: 0.36, strength: 0.44, activity: 0.55, flares: 0.5, rotation: 2.2, churn: 5 },
    { kelvin: 4400, cells: 5, marks: 0.8, cover: 0.32, threads: -0.7, contrast: 0.62, patches: 0.6, limb: 0.27, outline: 0.008, reach: 0.4, strength: 0.52, activity: 0.38, flares: 0.75, rotation: 1.6 },
    { kelvin: 5770, cells: 5.5, marks: 0.5, floor: 0.3, cover: 0.22, contrast: 0.44, patches: 0.3, limb: 0.25, warmth: 0.05, reach: 0.5, strength: 0.48, activity: 0.32, flares: 1 },
    { kelvin: 6700, cells: 5.4, marks: 0.5, floor: 0.32, cover: 0.1, threads: -0.3, contrast: 0.46, patches: 0.3, limb: 0.22, warmth: 0.07, reach: 0.45, strength: 0.6, activity: 0.2, rotation: 2 },
    { kelvin: 9500, cells: 5, floor: 0.32, cover: 0, threads: 0.3, contrast: 0.46, patches: 0.3, limb: 0.24, warmth: 0.08, reach: 0.5, strength: 0.75, activity: 0.08, rotation: 2.6 },
    { kelvin: 18000, cells: 4, floor: 0.32, cover: 0, threads: 0.4, contrast: 0.46, patches: 0.32, limb: 0.22, warmth: 0.08, reach: 0.62, strength: 0.85, activity: 0.08, rotation: 2.8 },
    { kelvin: 40000, cells: 3, floor: 0.32, cover: 0, threads: 0.5, contrast: 0.46, patches: 0.34, limb: 0.2, warmth: 0.1, reach: 0.85, strength: 1, activity: 0.1, rotation: 2.8 },
]
const GIANTS: readonly Row[] = [
    { kelvin: 2300, cells: 2.2, cover: 0.12, threads: -0.4, contrast: 0.85, patches: 0.5, limb: 0.42, warmth: 0.02, outline: 0.05, reach: 0.22, strength: 0.36, activity: 0.3, flares: 1.7, rotation: 0.9, churn: 2.4 },
    { kelvin: 4400, cells: 2.5, cover: 0.12, threads: -0.4, contrast: 0.74, patches: 0.5, limb: 0.36, outline: 0.03, reach: 0.3, strength: 0.48, activity: 0.26, flares: 1.6, rotation: 1, churn: 2.8 },
    { kelvin: 6700, cells: 2.9, cover: 0.05, threads: -0.2, contrast: 0.52, patches: 0.45, limb: 0.29, warmth: 0.06, outline: 0.02, reach: 0.45, strength: 0.7, activity: 0.18, flares: 1.3, rotation: 1.2, churn: 3 },
    { kelvin: 9500, cells: 2.9, floor: 0.32, cover: 0, threads: 0.25, contrast: 0.44, patches: 0.35, limb: 0.25, warmth: 0.07, outline: 0.012, reach: 0.55, strength: 0.8, activity: 0.12, flares: 1.3, churn: 3 },
    { kelvin: 40000, cells: 2.4, floor: 0.32, cover: 0, threads: 0.45, contrast: 0.44, patches: 0.35, limb: 0.21, warmth: 0.09, outline: 0.015, reach: 0.95, strength: 1, activity: 0.14, flares: 1.3, churn: 3 },
]
const SUPERGIANTS: readonly Row[] = [
    { kelvin: 2300, cells: 1.05, cover: 0, threads: -0.25, contrast: 0.86, patches: 0.45, limb: 0.43, warmth: 0.02, outline: 0.12, reach: 0.3, strength: 0.4, activity: 0.34, flares: 3, rotation: 0.4, churn: 1.2 },
    { kelvin: 3600, cells: 1.15, cover: 0, threads: -0.25, contrast: 0.84, patches: 0.45, limb: 0.42, warmth: 0.03, outline: 0.115, reach: 0.32, strength: 0.42, activity: 0.34, flares: 2.8, rotation: 0.4, churn: 1.2 },
    { kelvin: 5500, cells: 1.6, cover: 0, threads: -0.4, contrast: 0.75, patches: 0.6, limb: 0.36, warmth: 0.04, outline: 0.07, reach: 0.45, strength: 0.7, activity: 0.24, flares: 2.5, rotation: 0.6, churn: 1.8 },
    { kelvin: 9500, cells: 1.9, floor: 0.3, cover: 0, threads: 0.25, contrast: 0.42, patches: 0.42, limb: 0.26, warmth: 0.09, outline: 0.035, reach: 0.65, strength: 0.85, activity: 0.16, flares: 2.2, rotation: 0.8, churn: 2.2 },
    { kelvin: 40000, cells: 2, floor: 0.32, cover: 0, threads: 0.5, contrast: 0.4, patches: 0.4, limb: 0.21, warmth: 0.12, outline: 0.03, reach: 1.1, strength: 1, activity: 0.18, flares: 1.6, rotation: 1, churn: 2.4 },
]
// marks 0 leaves no spots, so Cover shows only as Cloud Deck cloud
const BROWN_DWARFS: readonly Row[] = [
    { kelvin: 250, cells: 3, marks: 0, cover: 0.72, threads: -0.1, contrast: 0.85, patches: 0.5, limb: 0.31, warmth: -0.06, reach: 0.06, strength: 0.18, activity: 0, flares: 0.5, rotation: 3.2, churn: 2.4 },
    { kelvin: 1000, cells: 3.2, marks: 0, cover: 0.62, threads: 0.1, contrast: 0.95, patches: 0.6, limb: 0.31, reach: 0.15, strength: 0.32, activity: 0.04, flares: 0.5, rotation: 3.4, churn: 3 },
    { kelvin: 2300, cells: 3.4, marks: 0, cover: 0.5, threads: 0.2, contrast: 1, patches: 0.7, limb: 0.32, reach: 0.26, strength: 0.42, activity: 0.2, flares: 0.5, rotation: 3.4, churn: 3.4 },
]
// Wind crosses its reach in about an eighth of a churn cycle, so these churn slowly
const WOLF_RAYETS: readonly Row[] = [
    { kelvin: 30000, cells: 2.6, cover: 0, threads: 0.2, contrast: 0.62, patches: 0.4, limb: 0.26, warmth: 0.12, outline: 0.12, reach: 1.1, strength: 0.9, activity: 0.3, flares: 1.4, rotation: 1, churn: 1.3 },
    { kelvin: 200000, cells: 3, floor: 0.2, cover: 0, threads: 0.6, contrast: 0.58, patches: 0.4, limb: 0.22, warmth: 0.14, outline: 0.09, reach: 1.5, strength: 1, activity: 0.3, flares: 1.3, rotation: 1.2, churn: 1.5 },
]
const CARBONS: readonly Row[] = [
    { kelvin: 1800, cells: 1.5, cover: 0, threads: -0.35, contrast: 0.88, patches: 0.45, limb: 0.46, warmth: -0.07, outline: 0.11, reach: 0.65, strength: 0.75, activity: 0.12, flares: 1.8, rotation: 0.4, churn: 1.3 },
    { kelvin: 3500, cells: 1.9, cover: 0, threads: -0.35, contrast: 0.86, patches: 0.45, warmth: -0.06, limb: 0.42, outline: 0.09, reach: 0.55, strength: 0.65, activity: 0.16, flares: 1.7, rotation: 0.5, churn: 1.5 },
]
const BABIES: readonly Row[] = [
    { kelvin: 2800, cells: 3, marks: 1.25, cover: 0.65, threads: -0.6, contrast: 0.95, patches: 0.95, limb: 0.37, outline: 0.045, reach: 1.5, strength: 0.65, activity: 0.95, flares: 1, rotation: 3, churn: 6 },
    { kelvin: 5600, cells: 3.4, marks: 1.15, cover: 0.5, threads: -0.4, contrast: 0.8, patches: 0.75, limb: 0.32, warmth: 0.04, outline: 0.035, reach: 1.4, strength: 0.65, activity: 0.85, flares: 1, rotation: 3.2, churn: 6 },
]
const FAST_SPINNERS: readonly Row[] = [
    { kelvin: 10000, cells: 4, floor: 0.32, cover: 0, threads: 0.3, contrast: 0.36, patches: 0.3, limb: 0.22, warmth: 0.02, squash: 0.66, poles: 0.75, reach: 0.45, strength: 0.75, activity: 0.14, rotation: 6, churn: 5 },
    { kelvin: 30000, cells: 3.6, floor: 0.32, cover: 0, threads: 0.45, contrast: 0.38, patches: 0.3, limb: 0.21, warmth: 0.03, squash: 0.7, poles: 0.7, reach: 0.6, strength: 0.85, activity: 0.14, rotation: 6, churn: 5 },
]

export interface KindInfo {
    readonly label: string
    readonly kelvin: readonly [number, number]
    // Dwarf to supergiant; one table means the kind sets the luminosity
    readonly rows: readonly (readonly Row[])[]
    // For a kind without a Luminosity slider
    readonly luminosity: number
    readonly palette: PaletteId
    readonly corona: CoronaStyle | null
}
export const KINDS: Readonly<Record<KindId, KindInfo>> = {
    normal: { label: 'Normal', kelvin: [2380, 45000], rows: [DWARFS, GIANTS, SUPERGIANTS], luminosity: 0, palette: 'vivid', corona: null },
    brownDwarf: { label: 'Brown Dwarf', kelvin: [250, 2270], rows: [BROWN_DWARFS], luminosity: 0, palette: 'vivid', corona: 'Glow' },
    wolfRayet: { label: 'Wolf-Rayet', kelvin: [35000, 142000], rows: [WOLF_RAYETS], luminosity: 0.8, palette: 'wolfRayet', corona: 'Wind' },
    carbon: { label: 'Carbon', kelvin: [2100, 3300], rows: [CARBONS], luminosity: 0.6, palette: 'carbon', corona: 'Soot' },
    baby: { label: 'Baby', kelvin: [2800, 5900], rows: [BABIES], luminosity: 0.1, palette: 'baby', corona: 'Envelope' },
    fastSpinner: { label: 'Fast Spinner', kelvin: [10400, 31400], rows: [FAST_SPINNERS], luminosity: 0.1, palette: 'vivid', corona: 'Glow' },
}
export const KIND_IDS = Object.keys(KINDS) as KindId[]

const TRAIT_IDS = Object.keys(BASE) as (keyof Traits)[]
const readRow = (rows: readonly Row[], kelvin: number): Traits => {
    const next = rows.findIndex((row) => row.kelvin >= kelvin)
    const high = { ...BASE, ...rows[next < 0 ? rows.length - 1 : next]! }
    const low = next > 0 ? { ...BASE, ...rows[next - 1]! } : high
    const t = low === high ? 0 : Math.log(kelvin / low.kelvin) / Math.log(high.kelvin / low.kelvin)
    return mixTraits(low, high, t)
}
const mixTraits = (low: Traits, high: Traits, t: number): Traits =>
    Object.fromEntries(TRAIT_IDS.map((key) => [key, low[key] + (high[key] - low[key]) * t])) as unknown as Traits

export const classTraits = (kind: KindId, kelvin: number, luminosity: number): Traits => {
    const read = KINDS[kind].rows.map((rows) => readRow(rows, kelvin))
    if (read.length === 1) return read[0]!
    const place = Math.min(1, Math.max(0, luminosity)) * (read.length - 1)
    const low = Math.min(read.length - 2, Math.floor(place))
    return mixTraits(read[low]!, read[low + 1]!, place - low)
}

export const classCorona = (kind: KindId, kelvin: number, luminosity: number): CoronaStyle => {
    const fixed = KINDS[kind].corona
    if (fixed) return fixed
    if (luminosity < 0.3) return kelvin > 4300 && kelvin < 7000 ? 'Streamers' : 'Glow'
    return luminosity > 0.5 && kelvin < 4800 ? 'Bubbly' : 'Glow'
}

export const SEED_ODDS = {
    // Each of ODDBALLS
    oddball: 1 / 15,
    brownDwarf: 1 / 12,
    // Of the normal stars
    giant: 0.4,
    impossible: 1 / 20,
    // Of the normal stars under bubblyUnder
    bubbly: 1 / 6,
    // Kelvin; above it, the blobs drown the star in white
    bubblyUnder: 8000,
    // Of the bright, unsteady stars
    pulse: 0.4,
} as const
const ODDBALLS = ['wolfRayet', 'carbon', 'baby', 'fastSpinner'] as const
const LETTERS = ['O', 'B', 'A', 'F', 'G', 'K', 'M'] as const
const GIANT_WEIGHTS = [1, 3, 1, 1, 1.5, 3, 4.5] as const

const limits = ([low, high]: readonly [number, number, ...unknown[]], value: number): number => Math.min(high, Math.max(low, value))
const snapKelvin = (kelvin: number): number => {
    const step = kelvin < 1000 ? 5 : kelvin < 10000 ? 10 : 100
    return Math.round(kelvin / step) * step
}
/* Kelvin, coolest and hottest */
const span = (letter: typeof LETTERS[number]): readonly [number, number] => {
    const coolest = kelvinOf(`${letter}9V`)
    const hottest = kelvinOf(letter === 'O' ? 'O3V' : `${letter}0V`)
    return [coolest ?? KINDS.normal.kelvin[0], hottest ?? KINDS.normal.kelvin[1]]
}

export interface Rolled {
    readonly kind: KindId
    readonly kelvin: number
    readonly luminosity: number
    readonly impossible: boolean
    readonly corona: CoronaStyle | null
    readonly pulse: number
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
    readonly nudge: Partial<Record<KnobId, number>>
}
/* `wanted` pins the kind; the seed still rolls the rest */
export const rollStar = (seed: number, wanted: KindChoice = 'seeded'): Rolled => {
    const stream = (salt: number) => createRng(deriveSeed(seed, salt)).next
    const kindRoll = stream(50)()
    const oddball = Math.floor(kindRoll / SEED_ODDS.oddball)
    const kind = wanted !== 'seeded' ? wanted
        : ODDBALLS[oddball] ?? (kindRoll < ODDBALLS.length * SEED_ODDS.oddball + SEED_ODDS.brownDwarf ? 'brownDwarf' : 'normal')
    const next = stream(51)
    const { kelvin: range, luminosity: fixed } = KINDS[kind]
    let kelvin = Math.exp(Math.log(range[0]) + Math.log(range[1] / range[0]) * next())
    let luminosity = fixed
    if (kind === 'normal') {
        const giant = next() < SEED_ODDS.giant
        let at = giant ? next() * GIANT_WEIGHTS.reduce((sum, weight) => sum + weight, 0) : next() * LETTERS.length
        let index = 0
        while (index < LETTERS.length - 1 && at >= (giant ? GIANT_WEIGHTS[index]! : 1)) { at -= giant ? GIANT_WEIGHTS[index]! : 1; index += 1 }
        const [cool, hot] = span(LETTERS[index]!)
        kelvin = Math.exp(Math.log(cool) + Math.log(hot / cool) * next())
        luminosity = giant ? 0.35 + 0.65 * next() : 0.08 * next()
    }
    const unsteady = kind === 'wolfRayet' || kind === 'carbon' || (kind === 'normal' && luminosity > 0.35)
    const beat = stream(52)
    const pulse = unsteady && beat() < SEED_ODDS.pulse ? 0.25 + 0.6 * beat() : 0
    const style = stream(54)()
    const bubbly = kind === 'normal' && style < SEED_ODDS.bubbly
    const pose = stream(55)
    const flavor = stream(56)
    const nudge = (amount: number): number => 1 + (flavor() * 2 - 1) * amount
    return {
        kind, kelvin: snapKelvin(limits(range, kelvin)), luminosity: Math.round(luminosity * 100) / 100, impossible: stream(57)() < SEED_ODDS.impossible,
        corona: bubbly ? 'Bubbly' : null, pulse: Math.round(pulse * 100) / 100,
        tilt: Math.round((pose() * 2 - 1) * 28), tip: Math.round((pose() * 2 - 1) * 24), pivot: Math.floor(pose() * 360),
        nudge: { scale: nudge(0.14), cover: nudge(0.4), contrast: nudge(0.1), patches: nudge(0.2), outline: nudge(0.25), reach: nudge(0.2), activity: nudge(0.4), rotation: nudge(0.3), churn: nudge(0.15) },
    }
}

export const COLOR_MODES = ['seeded', 'vivid', 'impossible'] as const
export type ColorMode = typeof COLOR_MODES[number]
/* Lies under every hand edit, so a released slider lands here */
export interface PresetLayer {
    readonly kelvin?: number | null
    readonly luminosity?: number | null
    readonly color?: ColorMode
    readonly colors?: StarColors
    readonly corona?: CoronaStyle
    readonly knobs?: Partial<StarKnobs>
    readonly tilt?: number
    readonly tip?: number
    readonly pivot?: number
    readonly disk?: boolean | DiskLookId
}
/* A null follows the preset, then the seed; `held` has the moved knobs */
export interface StarSettings {
    readonly seed: number
    readonly kind: KindChoice
    readonly kelvin: number | null
    readonly luminosity: number | null
    readonly color: ColorMode
    readonly trueColor: boolean
    readonly colors: StarColors | null
    readonly corona: CoronaStyle | null
    readonly held: Partial<StarKnobs>
    // Degrees
    readonly tilt: number | null
    readonly tip: number | null
    readonly pivot: number | null
    readonly preset: PresetLayer | null
}
export const settingsFor = (seed: number, part: Partial<StarSettings> = {}): StarSettings => ({
    seed, kind: 'seeded', kelvin: null, luminosity: null, color: 'seeded', trueColor: false, colors: null, corona: null, held: {}, tilt: null, tip: null, pivot: null, preset: null, ...part,
})

/* Drops the preset, and a temperature the new kind can't have */
export const withKind = (settings: StarSettings, kind: KindChoice): StarSettings => {
    const next = { ...settings, kind, preset: null }
    const { kelvin: [low, high] } = KINDS[rollStar(settings.seed, kind).kind]
    return settings.kelvin !== null && (settings.kelvin < low || settings.kelvin > high) ? { ...next, kelvin: null } : next
}

export interface Star {
    readonly seed: number
    readonly kind: KindId
    readonly kelvin: number
    readonly luminosity: number
    readonly cells: number
    readonly floor: number
    readonly marks: number
    readonly knobs: StarKnobs
    readonly standing: StarKnobs
    readonly corona: CoronaStyle
    readonly impossible: boolean
    readonly colors: StarColors
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
}
/* `calm` is for reduced motion */
export const resolveStar = (settings: StarSettings, calm = false): Star => {
    const rolled = rollStar(settings.seed, settings.kind)
    const { kind } = rolled
    const base = settings.preset ?? {}
    const kelvin = limits(KINDS[kind].kelvin, settings.kelvin ?? base.kelvin ?? rolled.kelvin)
    const luminosity = kind === 'normal' ? settings.luminosity ?? base.luminosity ?? rolled.luminosity : KINDS[kind].luminosity
    const { cells, floor, marks, ...traits } = classTraits(kind, kelvin, luminosity)
    const standing = Object.fromEntries(KNOB_IDS.map((id) => {
        const raw = base.knobs?.[id] ?? (id === 'pulse' ? rolled.pulse : traits[id] * (rolled.nudge[id] ?? 1))
        const calmed = calm && (id === 'rotation' || id === 'pulse') ? 0 : calm && id === 'churn' ? raw * 0.3 : raw
        const value = limits(KNOBS[id].range, calmed)
        return [id, id === 'scale' ? hundredths(value) : value]
    })) as unknown as StarKnobs
    const { palette } = KINDS[kind]
    const vivid = vividColors(kelvin, palette)
    const painted = settings.colors ?? (settings.trueColor || settings.color !== 'seeded' ? null : base.colors ?? null)
    const knobs = { ...standing, ...settings.held }
    const mode = settings.color === 'seeded' ? base.color ?? 'seeded' : settings.color
    const impossible = !painted && !settings.trueColor && (mode === 'impossible' || (mode === 'seeded' && rolled.impossible))
    return {
        seed: settings.seed, kind, kelvin, luminosity, cells, floor, marks, standing, knobs, impossible,
        colors: painted ?? (settings.trueColor ? trueColors(kelvin, palette) : impossible ? impossibleColors(vivid, seededScheme(settings.seed)) : vivid),
        corona: settings.corona ?? base.corona ?? (kelvin < SEED_ODDS.bubblyUnder ? rolled.corona : null) ?? classCorona(kind, kelvin, luminosity),
        // Whole degrees, as recipes and links hold them
        tilt: settings.tilt ?? wholeDegrees(base.tilt ?? rolled.tilt),
        tip: settings.tip ?? wholeDegrees(base.tip ?? tipWithDisk({ seed: settings.seed, kind, kelvin, luminosity }, rolled.tip)),
        pivot: settings.pivot ?? wholeDegrees(base.pivot ?? rolled.pivot),
    }
}

const MOST_OCTAVES = 7
// Assumed frequency step between octaves
const OCTAVE_STEP = 2.17
export const octavesFor = (cells: number, scale: number, detail: number, pixels: number): number => {
    const finest = 1 + Math.floor(Math.log(pixels / 2 / (cells / scale) / 1.6) / Math.log(OCTAVE_STEP))
    return Math.max(1, Math.min(MOST_OCTAVES, finest, 4 + detail + (cells < 2 ? 1 : 0)))
}

// Seconds
const STILL_LOOP = 24
const PULSE_BEAT = 9
export interface Loop {
    // One turn, or one churn cycle on a star that doesn't turn
    readonly seconds: number
    readonly churns: number
    readonly pulses: number
    // 1, −1, or 0
    readonly turns: number
}
export const loopOf = ({ rotation, churn }: Pick<StarKnobs, 'rotation' | 'churn'>): Loop => {
    const turning = Math.abs(rotation) > 0.001
    const seconds = turning ? 60 / Math.abs(rotation) : churn > 0 ? 60 / churn : STILL_LOOP
    return {
        seconds, turns: turning ? Math.sign(rotation) : 0,
        churns: churn > 0 ? Math.max(1, Math.round(churn * seconds / 60)) : 0,
        pulses: Math.max(1, Math.round(seconds / PULSE_BEAT)),
    }
}

type Classed = Pick<Star, 'kind' | 'kelvin' | 'luminosity'>
// Kelvin; the nitrogen-rich Wolf-Rayets are mostly the cooler ones
const CARBON_RICH = 60000
const rowsOf = (name: Exclude<LuminosityClass, 'V'>) => GIANT_ROWS[name] as readonly { type: string, kelvin: number, radius: number }[]
// Share past either end of a table that still counts as inside it
const SLACK = 0.02
const covers = (rows: readonly { readonly kelvin: number }[], kelvin: number): boolean =>
    kelvin <= rows[0]!.kelvin * (1 + SLACK) && kelvin >= rows[rows.length - 1]!.kelvin * (1 - SLACK)
export const measuredKind = ({ kind, kelvin }: Pick<Star, 'kind' | 'kelvin'>) => kind === 'wolfRayet' ? REAL_KINDS[kelvin > CARBON_RICH ? 'wc' : 'wn']
    : kind === 'carbon' ? REAL_KINDS.carbon : kind === 'baby' ? REAL_KINDS.tTauri : kind === 'fastSpinner' ? REAL_KINDS.be : null
/* Past either end of its table, a giant class borrows class III's type, and the coolest say so */
export const classCode = ({ kind, kelvin, luminosity }: Classed): string => {
    if (kind === 'wolfRayet') return kelvin > CARBON_RICH ? 'WC' : 'WN'
    if (kind === 'carbon') return 'C'
    // e marks emission lines
    if (kind === 'baby' || kind === 'fastSpinner') return `${classOf(kelvin, 'V')}e`
    const name = luminosityClassAt(luminosity)
    if (name === 'V' || covers(rowsOf(name), kelvin)) return classOf(kelvin, name)
    const borrowed = classOf(kelvin, 'III').replace('III', name)
    const usual = rowsOf('III')
    return kelvin >= usual[usual.length - 1]!.kelvin * (1 - SLACK) ? borrowed : `${borrowed} or later`
}

interface Sized { readonly kelvin: number, readonly radius: number | null }
const radiusAt = (rows: readonly Sized[], kelvin: number): number => {
    const known = rows.filter((row): row is { kelvin: number, radius: number } => row.radius !== null)
    const next = known.findIndex((row) => row.kelvin <= kelvin)
    const cool = known[next < 0 ? known.length - 1 : next]!
    const hot = next > 0 ? known[next - 1]! : cool
    const t = hot.kelvin === cool.kelvin ? 0 : Math.log(kelvin / cool.kelvin) / Math.log(hot.kelvin / cool.kelvin)
    return cool.radius * (hot.radius / cool.radius) ** t
}
/* Past the hot end, width changes as class III's does; past the cool end, light holds, so width goes as 1/kelvin² */
const giantRadius = (name: Exclude<LuminosityClass, 'V'>, kelvin: number): number => {
    const [rows, usual] = [rowsOf(name), rowsOf('III')]
    const [hot, cool] = [rows[0]!, rows[rows.length - 1]!]
    if (kelvin > hot.kelvin) return hot.radius * radiusAt(usual, kelvin) / radiusAt(usual, hot.kelvin)
    if (kelvin < cool.kelvin) return cool.radius * (cool.kelvin / Math.max(kelvin, Math.min(cool.kelvin, usual[usual.length - 1]!.kelvin))) ** 2
    return radiusAt(rows, kelvin)
}
/* Solar radii */
export const radiusOf = ({ kind, kelvin, luminosity }: Classed): number => {
    const measured = measuredKind({ kind, kelvin })
    if (measured) return measured.typicalRadius
    const place = Math.min(1, Math.max(0, luminosity)) * (LUMINOSITY_CLASSES.length - 1)
    const low = Math.min(LUMINOSITY_CLASSES.length - 2, Math.floor(place))
    const read = (index: number): number => {
        const name = LUMINOSITY_CLASSES[index]![0]
        return name === 'V' ? radiusAt(MAIN_SEQUENCE, kelvin) : giantRadius(name, kelvin)
    }
    return read(low) ** (1 - place + low) * read(low + 1) ** (place - low)
}
