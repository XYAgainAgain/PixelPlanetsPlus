import { createRng, deriveSeed } from '../../rng'
import { offEdge } from '../disk/spec'
import { hundredths, wholeDegrees } from '../settings'
import { SUN_KM } from '../star/buddy'
import type { StarCard } from '../star/follow'
import { calmed, type SharedLoop } from '../star/spec'
import { deadColors, type DeadColors } from './palettes'

export type KindId = 'whiteDwarf' | 'neutronStar' | 'magnetar'
export type KindChoice = 'seeded' | KindId
export const KINDS: Readonly<Record<KindId, { readonly label: string, readonly kelvin: readonly [number, number], readonly odds: number }>> = {
    whiteDwarf: { label: 'White Dwarf', kelvin: [3500, 150_000], odds: 1 / 2 },
    neutronStar: { label: 'Neutron Star', kelvin: [200_000, 2_000_000], odds: 1 / 4 },
    magnetar: { label: 'Magnetar', kelvin: [1_000_000, 10_000_000], odds: 1 / 4 },
}
export const KIND_IDS = Object.keys(KINDS) as KindId[]

export interface DeadKnobs {
    // Share of Pixels
    readonly size: number
    readonly scale: number
    readonly detail: number
    readonly cover: number
    readonly ripples: number
    readonly crystal: number
    readonly twoFaced: number
    // Schwarzschild radius over the star's
    readonly bend: number
    readonly cracks: number
    readonly contrast: number
    readonly limb: number
    readonly warmth: number
    readonly hatch: number
    // Halves of Pixels above the edge
    readonly reach: number
    readonly strength: number
    readonly field: number
    readonly tangle: number
    readonly quakes: number
    // Turns a minute; negative runs backward
    readonly rotation: number
    // Cycles a minute
    readonly churn: number
}
export type KnobId = keyof DeadKnobs
export interface KnobInfo {
    readonly label: string
    readonly card: Exclude<StarCard, 'pose'>
    readonly range: readonly [number, number, number]
    // What it changes on each kind that shows it
    readonly kinds: Readonly<Partial<Record<KindId, string>>>
}
const EVERY: KnobInfo['kinds'] = { whiteDwarf: '', neutronStar: '', magnetar: '' }
const knob = (label: string, card: KnobInfo['card'], range: KnobInfo['range'], kinds = EVERY): KnobInfo => ({ label, card, range, kinds })
export const KNOBS: Readonly<Record<KnobId, KnobInfo>> = {
    size: knob('Size', 'star', [0.08, 1, 0.01], { neutronStar: '', magnetar: '' }),
    scale: knob('Scale', 'surface', [0.33, 3, 0.01], { whiteDwarf: 'Ripple and Facet Size', neutronStar: 'Hot Spot Size', magnetar: 'Crack Size' }),
    detail: knob('Detail', 'surface', [-2, 3, 1]),
    cover: knob('Cover', 'surface', [0, 1, 0.01], { whiteDwarf: 'Rubble Scars', neutronStar: 'Hot Spots', magnetar: 'Hot Spots' }),
    ripples: knob('Ripples', 'surface', [0, 1, 0.01], { whiteDwarf: '' }),
    crystal: knob('Crystal', 'surface', [0, 1, 0.01], { whiteDwarf: '' }),
    twoFaced: knob('Two-Faced', 'surface', [0, 1, 0.01], { whiteDwarf: '' }),
    bend: knob('Light Bending', 'surface', [0, 0.5, 0.01], { neutronStar: '', magnetar: '' }),
    cracks: knob('Cracks', 'surface', [0, 1, 0.01], { magnetar: '' }),
    contrast: knob('Contrast', 'surface', [0, 1.4, 0.01]),
    limb: knob('Edge Shade', 'surface', [0, 1, 0.01]),
    warmth: knob('Heat', 'surface', [-0.5, 0.5, 0.01]),
    hatch: knob('Dither Width', 'surface', [0, 1, 0.01]),
    reach: knob('Reach', 'corona', [0.05, 2, 0.01]),
    strength: knob('Strength', 'corona', [0, 1, 0.01]),
    field: knob('Field', 'corona', [0, 1, 0.01], { magnetar: '' }),
    tangle: knob('Tangle', 'corona', [0, 1, 0.01], { magnetar: '' }),
    quakes: knob('Starquakes', 'corona', [0, 1, 0.01], { magnetar: '' }),
    rotation: knob('Rotation', 'motion', [-8, 8, 0.1]),
    churn: knob('Churn', 'motion', [0, 12, 0.1]),
}
export const KNOB_IDS = Object.keys(KNOBS) as KnobId[]

type Row = { readonly kelvin: number } & Partial<DeadKnobs>
const BASE: DeadKnobs = {
    size: 1, scale: 1, detail: 0, cover: 0, ripples: 0, crystal: 0, twoFaced: 0, bend: 0, cracks: 0, contrast: 0.6, limb: 0.4, warmth: 0, hatch: 0.6,
    reach: 0.4, strength: 0.6, field: 0, tangle: 0, quakes: 0, rotation: 1.5, churn: 4,
}
/* Coolest first */
const ROWS: Readonly<Record<KindId, readonly Row[]>> = {
    whiteDwarf: [
        { kelvin: 3500, ripples: 0.45, limb: 0.5, warmth: -0.02, reach: 0.25, strength: 0.4, rotation: 1.2, churn: 3 },
        { kelvin: 12_000, ripples: 0.6, limb: 0.46, warmth: 0.04, reach: 0.4, strength: 0.6 },
        { kelvin: 150_000, ripples: 0.7, limb: 0.42, warmth: 0.06, reach: 0.7, strength: 0.9, rotation: 2 },
    ],
    neutronStar: [
        { kelvin: 200_000, size: 0.22, cover: 0.45, bend: 0.33, contrast: 0.9, limb: 0.3, reach: 0.6, strength: 0.6, rotation: 2.4, churn: 6 },
        { kelvin: 2_000_000, size: 0.22, cover: 0.45, bend: 0.33, contrast: 0.9, limb: 0.24, reach: 0.9, strength: 0.9, rotation: 3, churn: 6 },
    ],
    magnetar: [
        { kelvin: 1_000_000, size: 0.28, cover: 0.3, bend: 0.25, cracks: 0.45, contrast: 0.8, limb: 0.3, reach: 0.7, strength: 0.65, field: 0.55, tangle: 0.5, quakes: 0.2, rotation: 1.2 },
        { kelvin: 10_000_000, size: 0.28, cover: 0.35, bend: 0.25, cracks: 0.6, contrast: 0.8, limb: 0.26, reach: 1, strength: 0.9, field: 0.75, tangle: 0.6, quakes: 0.35, rotation: 1.4 },
    ],
}
// Kelvin
const FREEZING = 13_000
const FROZEN = 5000
const share = (from: number, to: number, kelvin: number): number => Math.min(1, Math.max(0, Math.log(kelvin / from) / Math.log(to / from)))

const traitsAt = (kind: KindId, kelvin: number): DeadKnobs => {
    const rows = ROWS[kind]
    const next = Math.max(1, rows.findIndex((row) => row.kelvin >= kelvin))
    const [low, high] = [{ ...BASE, ...rows[next - 1]! }, { ...BASE, ...rows[next]! }]
    const t = share(low.kelvin, high.kelvin, kelvin)
    const read = Object.fromEntries(KNOB_IDS.map((id) => [id, low[id] + (high[id] - low[id]) * t])) as unknown as DeadKnobs
    return kind === 'whiteDwarf' ? { ...read, crystal: share(FREEZING, FROZEN, kelvin) } : read
}

/* Cells per star radius at Scale 1 */
export const CELLS: Readonly<Record<KindId, number>> = { whiteDwarf: 3, neutronStar: 1.7, magnetar: 1.9 }

export const SEED_ODDS = {
    twoFaced: 1 / 15, impossible: 1 / 20,
    // Of the white dwarfs
    debris: 1 / 6,
    // Of the debris; STYLE_ODDS in ../ring/seeded.ts splits the rest
    disk: 1 / 5,
} as const
export type Debris = 'disk' | 'ring'
const limits = ([low, high]: readonly [number, number, ...unknown[]], value: number): number => Math.min(high, Math.max(low, value))

export const rollDead = (seed: number, wanted: KindChoice = 'seeded') => {
    const stream = (salt: number) => createRng(deriveSeed(seed, salt)).next
    let left = stream(150)()
    const kind = wanted !== 'seeded' ? wanted : KIND_IDS.find((id) => (left -= KINDS[id].odds) < 0) ?? 'magnetar'
    const { kelvin: [low, high] } = KINDS[kind]
    const pose = stream(152)
    const flavor = stream(153)
    const nudge = (amount: number): number => 1 + (flavor() * 2 - 1) * amount
    const faces = stream(154)
    const scars = stream(155)
    const wreck = stream(157)
    const debris: Debris | null = kind !== 'whiteDwarf' || wreck() >= SEED_ODDS.debris ? null : wreck() < SEED_ODDS.disk ? 'disk' : 'ring'
    const [tilt, tip] = [(pose() * 2 - 1) * 28, (pose() * 2 - 1) * 24]
    return {
        kind,
        kelvin: limits([low, high], Number((low * (high / low) ** stream(151)()).toPrecision(3))),
        impossible: stream(156)() < SEED_ODDS.impossible,
        twoFaced: kind === 'whiteDwarf' && faces() < SEED_ODDS.twoFaced ? hundredths(0.4 + 0.2 * faces()) : 0,
        debris,
        scars: hundredths(0.35 + 0.35 * scars()),
        tilt, tip: debris ? offEdge(tip) : tip, pivot: Math.floor(pose() * 360),
        nudge: { size: nudge(0.12), scale: nudge(0.15), cover: nudge(0.3), ripples: nudge(0.2), cracks: nudge(0.2), reach: nudge(0.2), field: nudge(0.2), tangle: nudge(0.4), quakes: nudge(0.4), rotation: nudge(0.3), churn: nudge(0.15) } as Partial<DeadKnobs>,
    }
}

export const COLOR_MODES = ['seeded', 'vivid', 'impossible'] as const
export type ColorMode = typeof COLOR_MODES[number]
/* Lies under every hand edit; a released slider lands here */
export interface PresetLayer {
    readonly kelvin: number
    readonly colors?: DeadColors
    readonly knobs?: Partial<DeadKnobs>
    readonly tilt?: number
    readonly tip?: number
    readonly pivot?: number
}
export interface DeadSettings {
    readonly seed: number
    readonly kind: KindChoice
    readonly kelvin: number | null
    readonly color: ColorMode
    readonly trueColor: boolean
    readonly held: Partial<DeadKnobs>
    // Degrees
    readonly tilt: number | null
    readonly tip: number | null
    readonly pivot: number | null
    readonly debris: boolean
    readonly preset: PresetLayer | null
}
export const settingsFor = (seed: number, part: Partial<DeadSettings> = {}): DeadSettings =>
    ({ seed, kind: 'seeded', kelvin: null, color: 'seeded', trueColor: false, held: {}, tilt: null, tip: null, pivot: null, debris: false, preset: null, ...part })

export interface DeadStar {
    readonly seed: number
    readonly kind: KindId
    readonly kelvin: number
    readonly knobs: DeadKnobs & SharedLoop
    readonly standing: DeadKnobs
    readonly impossible: boolean
    readonly colors: DeadColors
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
}
/* `calm` is for reduced motion, and stops even hand-set starquakes, because they flash */
export const resolveDead = (settings: DeadSettings, calm = false): DeadStar => {
    const rolled = rollDead(settings.seed, settings.kind)
    const { kind } = rolled
    const { preset } = settings
    const kelvin = limits(KINDS[kind].kelvin, settings.kelvin ?? preset?.kelvin ?? rolled.kelvin)
    const traits = traitsAt(kind, kelvin)
    const rolls: Partial<DeadKnobs> = kind === 'whiteDwarf' ? { twoFaced: rolled.twoFaced, cover: rolled.scars, size: 1 } : {}
    const standing = Object.fromEntries(KNOB_IDS.map((id) => {
        const raw = id === 'cover' && kind === 'whiteDwarf' && !settings.debris ? 0 : preset?.knobs?.[id] ?? rolls[id] ?? traits[id] * (rolled.nudge[id] ?? 1)
        return [id, hundredths(limits(KNOBS[id].range, calm ? calmed(id, raw) : raw))]
    })) as unknown as DeadKnobs
    const held = Object.fromEntries(Object.entries(settings.held).filter(([id]) => KNOBS[id as KnobId].kinds[kind] !== undefined))
    const mode = settings.color !== 'seeded' ? settings.color : !preset && rolled.impossible ? 'impossible' : 'vivid'
    const painted = settings.color === 'seeded' && !settings.trueColor ? preset?.colors ?? null : null
    const impossible = !painted && !settings.trueColor && mode === 'impossible'
    return {
        seed: settings.seed, kind, kelvin, standing, knobs: { ...standing, ...held, ...(calm && { quakes: 0 }) }, impossible,
        colors: painted ?? deadColors(kelvin, kind === 'whiteDwarf' ? 'whiteDwarf' : 'xRay', settings.trueColor ? 'true' : impossible ? 'impossible' : 'vivid', settings.seed),
        tilt: settings.tilt ?? wholeDegrees(preset?.tilt ?? rolled.tilt),
        tip: settings.tip ?? wholeDegrees(preset?.tip ?? rolled.tip),
        pivot: settings.pivot ?? wholeDegrees(preset?.pivot ?? rolled.pivot),
    }
}

// Solar radii: 12.33 km at 1.4 solar masses (Raaijmakers et al. 2021, arXiv:2105.06981)
const NEUTRON_RADIUS = 12.33 / SUN_KM
/* Solar masses in, solar radii out (Nauenberg 1972, for carbon and oxygen) */
const dwarfRadius = (mass: number): number => 0.01125 * Math.sqrt((1.454 / mass) ** (2 / 3) - (mass / 1.454) ** (2 / 3))
export const radiusOf = ({ kind, seed }: Pick<DeadStar, 'kind' | 'seed'>): number =>
    // Most are about 0.6 solar masses, and few pass 1
    kind === 'whiteDwarf' ? dwarfRadius(0.52 + 0.6 * createRng(deriveSeed(seed, 159)).next() ** 3) : NEUTRON_RADIUS
