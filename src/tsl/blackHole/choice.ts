/* Free of three.js, so links, recipes, and frames can share it */
import { KINDS, LOOKS, specOf, type HoleSpec, type KindId, type LookId, type Palette } from '../../shared/blackHole/kinds.js'
import { glowOf, paletteOf } from '../../shared/blackHole/palette.js'
import { createRng, deriveSeed } from '../../shared/rng.js'
import type { ChoiceFields, Range } from '../../share/fields'
import { toHex, toLch } from '../oklch'
import { halfHeight, outerEdge, type Host, type HostBody, type RingSpec } from '../ring/spec'
import { hundredths, type PlanetKnobs } from '../settings'

export interface HoleKnobs {
    readonly kind: KindId
    readonly look: LookId | null
    readonly size: number
    // The outer edge is 1.5 × 5^width times as far out as the kind's inner edge
    readonly width: number
    // Horizon radii
    readonly inner: number
    readonly brightness: number
    readonly beaming: number
    readonly tint: number
    readonly glow: number
    readonly arms: number
    readonly bend: boolean
    readonly ring: number
    readonly jetsOn: boolean
    // Horizon radii
    readonly jets: number
    readonly jetWidth: number
    readonly knots: number
    // Times the disk's cycles
    readonly jetFlow: number
    // The hottest gas under True Color; null where the palette paints it
    readonly kelvin: number | null
    // true for ↺. Counts only at Rotation 0, because Rotation rules everywhere else.
    readonly back: boolean
}

type NumberKnob = { [K in keyof HoleKnobs]: HoleKnobs[K] extends number ? K : never }[keyof HoleKnobs]
export const HOLE_RANGES: Readonly<Record<NumberKnob, Range>> = {
    size: [0.4, 2, 0.01], width: [-0.36, 1.36, 0.01], brightness: [0.2, 1.4, 0.01], beaming: [0, 1, 0.01], ring: [0, 1, 0.01], jets: [6, 40, 0.5],
    inner: [1.5, 6, 0.1], tint: [0, 1, 0.01], glow: [0, 1, 0.01], arms: [1, 6, 1], jetWidth: [0, 1, 0.01], knots: [0, 1, 0.01], jetFlow: [0.25, 2, 0.25],
}
export const KELVIN: Range = [3000, 25_000, 1]
const NUMBER_KNOBS = Object.keys(HOLE_RANGES) as NumberKnob[]
export const KIND_IDS = Object.keys(KINDS) as KindId[]

/* Horizon radii in a planet's width at Size 1 */
export const HOLE_WIDTH = 20
const NARROWEST = 1.5
const WIDEST = 5
// Horizon radii that bent light shows a disk, then a ring, past its edge
const BENT = 1.3
const RING_BENT = 0.7
// A jet with its lobe, over its length, and how wide that lobe is
const JET_REACH = 1.32
const LOBE = 0.32
// Horizon radii
const RING_EDGE = 2.7
// Horizon radii at Size 1, so that the stage holds both jets
const LONGEST = 13

const SIZES: Readonly<Record<KindId, number>> = { hero: 1, quasar: 0.5, lil: 0.8, hungry: 1, quiet: 1.8, flat: 0.95 }

export const fit = (key: NumberKnob, value: number): number => {
    const [low, high, step] = HOLE_RANGES[key]
    return hundredths(Math.min(high, Math.max(low, Math.round(value / step) * step)))
}
/* Horizon radii */
export const outerOf = ({ kind, width, inner }: Pick<HoleKnobs, 'kind' | 'width' | 'inner'>): number =>
    Math.max(KINDS[kind].inner * NARROWEST * WIDEST ** width, inner * 1.3)
export const widthFor = (kind: KindId, outer: number): number => fit('width', Math.log(outer / KINDS[kind].inner / NARROWEST) / Math.log(WIDEST))
/* Horizon radii that every kind can reach */
export const OUTER_RANGE = [2.6, 22.5] as const

const jetsFor = (outer: number, size: number): number => fit('jets', Math.min(outer * 1.85, LONGEST / size))
// Foot, flare, and opening at Jet Width 0 and 1
const JET_SHAPES = [[0.34, 0.03, 0.005], [0.5, 0.16, 0.024]] as const
// By the count of arms: turns of the pattern in a cycle, and the pitch
const ARMS = [[0.25, 0.8], [0.5, 0.5], [0.34, 0.7], [0.5, 0.5], [0.6, 0.42], [0.7, 0.36]] as const

/* Coldest and hottest, fitted to the kinds' True Color palettes */
const gasRange = (hottest: number): readonly [number, number] => [2000 * (hottest / 8000) ** 0.33, hottest]

const standingHole = (kind: KindId, look: LookId | null = KINDS[kind].look): HoleKnobs => {
    const { inner, outer, brightness, beaming, tint, glow, arms, bend, ring, jetLength, jetShape, knots, jetFlow, spin } = specOf(kind, look)
    return {
        kind, look, size: SIZES[kind], width: widthFor(kind, outer), inner, brightness, beaming, tint, glow, arms, bend, ring,
        jetsOn: jetLength > 0, jets: jetLength || jetsFor(outer, SIZES[kind]), jetWidth: jetShape[0] === JET_SHAPES[0][0] ? 0 : 1, knots, jetFlow, kelvin: null, back: spin > 0,
    }
}

/* Pose and spin are the kind's; body.ts gets the live ones separately */
export const specFor = (hole: HoleKnobs, seed: number): HoleSpec => {
    const { kind, look, jetsOn, jets, jetWidth, width: _width, kelvin: _kelvin, back: _back, ...same } = hole
    const [armTurns, pitch] = ARMS[hole.arms - 1]!
    return {
        ...specOf(kind, look), ...same, outer: outerOf(hole), armTurns, pitch, jetLength: jetsOn ? jets : 0,
        jetShape: JET_SHAPES[0].map((thin, i) => thin * (1 - jetWidth) + JET_SHAPES[1][i]! * jetWidth) as [number, number, number],
        // The shader takes 32 bits
        seed: seed < 2 ** 32 ? seed : deriveSeed(seed, 300),
    }
}

export const SLOTS = [
    'Coolest Gas', 'Cool Gas', 'Mild Gas', 'Warm Gas', 'Hot Gas', 'Hottest Gas', 'Gas in Shade', 'Flare', 'Photon Ring', 'Jet Edge', 'Dim Jet', 'Jet', 'Bright Jet', 'Jet Core',
] as const

const screenHex = (rgb: readonly number[]): string => `#${rgb.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`
const slotsOf = (palette: Palette): string[] => [...palette.disk!, palette.night, palette.flash ?? '#ffffff', palette.ring ?? screenHex(paletteOf(palette).ring), ...palette.jet!]
/* True Color's gas also cools as it dims, which 6 colors can't hold */
export const paletteFrom = (colors: readonly string[], { kelvin }: HoleKnobs): Omit<Palette, 'name'> =>
    ({ ...(kelvin ? { kelvin: gasRange(kelvin) } : { disk: colors.slice(0, 6) }), night: colors[6]!, flash: colors[7]!, ring: colors[8]!, jet: colors.slice(9) })

const SPACE = '#05060c'
export const trueGas = (kelvin: number): readonly string[] => {
    const [cold, hot] = gasRange(kelvin)
    return Array.from({ length: 6 }, (_, i) => screenHex(glowOf(cold * (hot / cold) ** (i / 5))))
}
export const trueRing = (kelvin: number): string => screenHex(paletteOf({ name: '', kelvin: gasRange(kelvin), night: SPACE }).ring)
export const trueColors = (kind: KindId): { readonly kelvin: number, readonly colors: readonly string[] } => {
    const { night = SPACE, jet = painted(kind)[0]!.jet!, kelvin: range } = KINDS[kind].palettes['true'] ?? {}
    const kelvin = range?.[1] ?? 12_000
    return { kelvin, colors: [...trueGas(kelvin), night, '#ffffff', trueRing(kelvin), ...jet] }
}
export const isTrueGas = (kelvin: number, colors: readonly string[]): boolean => trueGas(kelvin).every((hex, slot) => hex === colors[slot]?.toLowerCase())

const painted = (kind: KindId): Palette[] => Object.values(KINDS[kind].palettes).filter(({ kelvin }) => !kelvin)
const EVERY_PALETTE = KIND_IDS.flatMap(painted)
const turnedHue = (hex: string, degrees: number): string => {
    const [light, chroma, hue] = toLch(hex)
    return toHex([light, chroma, (hue + degrees + 360) % 360])
}

type Roll = () => number
const pick = <T>(roll: Roll, from: readonly T[]): T => from[Math.floor(roll() * from.length)]!
const weighed = <T extends string>(roll: Roll, weights: Readonly<Record<T, number>>): T => {
    let left = roll() * Object.values<number>(weights).reduce((sum, weight) => sum + weight, 0)
    return (Object.keys(weights) as T[]).find((id) => (left -= weights[id]) < 0) ?? Object.keys(weights)[0] as T
}

const HOME_ODDS: Readonly<Record<KindId, number>> = { hero: 0.72, quasar: 0.5, lil: 0.5, hungry: 0.6, flat: 0.5, quiet: 0 }
const OTHERS: Partial<Record<KindId, readonly LookId[]>> = { hero: ['spiral', 'swirl', 'ringlets', 'threads'] }
const KIND_ODDS: Readonly<Record<KindId, number>> = { hero: 30, quasar: 17, lil: 17, hungry: 17, flat: 12, quiet: 7 }
// Dim yellow reads as olive or brown
const muddy = (hex: string): boolean => {
    const [light, chroma, hue] = toLch(hex)
    return chroma > 0.04 && light < 0.7 && hue > 68 && hue < 136
}
const rollColors = (roll: Roll, from: readonly Palette[], turns: number): string[] => {
    const plain = slotsOf(pick(roll, from))
    const [far, jets] = [roll() < turns, roll() < 0.3 ? pick(roll, EVERY_PALETTE).jet! : null]
    let colors = plain
    for (let tries = 0; tries < 8; tries += 1) {
        const turn = far ? roll() * 360 : (roll() * 2 - 1) * 16
        const turned = plain.map((hex) => turnedHue(hex, turn))
        if (turned.some(muddy)) continue
        colors = turned
        break
    }
    return jets ? [...colors.slice(0, 9), ...jets] : colors
}

interface Seeded {
    readonly hole: HoleKnobs
    readonly colors: readonly string[]
    // Degrees
    readonly pose: { readonly tilt: number, readonly tip: number, readonly pivot: number }
}
const rollHole = (seed: number): Seeded => {
    const roll = createRng(deriveSeed(seed, 301)).next
    const spread = (amount: number): number => (roll() * 2 - 1) * amount
    const kind = weighed(roll, KIND_ODDS)
    // A bare hole needs a sky behind it, so no seed has one
    const look = roll() < HOME_ODDS[kind] ? KINDS[kind].look! : pick(roll, OTHERS[kind] ?? LOOKS)
    const standing = standingHole(kind, look)
    const width = fit('width', standing.width + spread(0.12))
    const across = outerOf({ ...standing, width }) * 2 / HOLE_WIDTH
    const size = fit('size', Math.min(1.08, Math.max(standing.jetsOn ? 0.6 : look === 'stream' ? 0.9 : 0.8, standing.size * (1 + spread(0.14)) * across)) / across)
    const armed = roll() < 0.1
    const jets = standing.jetsOn ? standing.jets * (1 + spread(0.2)) : armed ? outerOf(standing) * (1.5 + roll() * 0.7) : 0
    const hole: HoleKnobs = {
        ...standing, width, size, jetsOn: jets > 0, jets: jets ? fit('jets', Math.min(jets, LONGEST / size)) : jetsFor(outerOf({ ...standing, width }), size),
        // A kind's brightness suits its first palette, and darker ones need more
        brightness: fit('brightness', standing.brightness + (look === 'body' ? 0 : 0.06) + spread(0.05)), beaming: fit('beaming', standing.beaming + spread(0.15)), ring: fit('ring', standing.ring + spread(0.15)),
        back: roll() < 0.35,
    }
    const colors = rollColors(roll, roll() < 0.55 ? painted(kind) : EVERY_PALETTE, 0.2)
    const [mood, lean] = [roll(), roll()]
    const open = mood < 0.68 ? (look === 'stream' ? 20 : 13) + 20 * lean : mood < 0.92 || look === 'stream' ? 33 + 27 * lean : 5 + 7 * lean
    return {
        hole, colors,
        pose: { tilt: (Math.round(spread(36)) + 360) % 360, tip: Math.round(roll() < 0.25 ? -open : open), pivot: Math.floor(roll() * 360) },
    }
}
let last: { readonly seed: number, readonly rolled: Seeded } | null = null
export const seededHole = (seed: number): Seeded => {
    if (last?.seed !== seed) last = { seed, rolled: rollHole(seed) }
    return last.rolled
}
export const holeOf = (seed: number, knobs: PlanetKnobs | undefined): HoleKnobs => knobs?.hole ?? seededHole(seed).hole
export const randomHoleColors = (roll: Roll): string[] => rollColors(roll, EVERY_PALETTE, 0.5)

interface HolePalette { readonly id: string, readonly name: string, readonly kind: string, readonly colors: readonly string[] }
export const HOLE_PALETTES: readonly HolePalette[] = KIND_IDS.flatMap((kind) => Object.entries(KINDS[kind].palettes)
    .flatMap(([id, palette]) => palette.kelvin ? [] : [{ id: `${kind}-${id}`, name: palette.name, kind: KINDS[kind].name, colors: slotsOf(palette) }]))

export type HoleCard = 'hole' | 'disk' | 'jets'
const CARDS: Readonly<Record<keyof HoleKnobs, HoleCard | 'motion'>> = {
    size: 'hole', ring: 'hole', kelvin: 'hole',
    kind: 'disk', look: 'disk', width: 'disk', inner: 'disk', brightness: 'disk', beaming: 'disk', tint: 'disk', glow: 'disk', arms: 'disk', bend: 'disk',
    jetsOn: 'jets', jets: 'jets', jetWidth: 'jets', knots: 'jets', jetFlow: 'jets',
    back: 'motion',
}
export const keepHole = (next: HoleKnobs, kept: HoleKnobs, locked: (card: HoleCard | 'motion') => boolean): HoleKnobs =>
    ({ ...next, ...Object.fromEntries((Object.keys(CARDS) as (keyof typeof CARDS)[]).filter((key) => locked(CARDS[key])).map((key) => [key, kept[key]])) })
/* Each disk has a brightness that suits it, and a change by hand carries over */
export const withLook = (hole: HoleKnobs, look: LookId | null): Pick<HoleKnobs, 'look' | 'brightness'> =>
    ({ look, brightness: fit('brightness', hole.brightness + specOf(hole.kind, look).brightness - specOf(hole.kind, hole.look).brightness) })

const sameHole = (a: HoleKnobs, b: HoleKnobs): boolean => (Object.keys(a) as (keyof HoleKnobs)[]).every((key) => a[key] === b[key])
/* undefined where the seed gives the same */
export const holeKnob = (seed: number, hole: HoleKnobs): HoleKnobs | undefined => sameHole(hole, seededHole(seed).hole) ? undefined : hole

/* Throws past the ids or the ranges */
export const holeFields = (to: ChoiceFields, standing: HoleKnobs, hole: HoleKnobs): HoleKnobs => {
    const kept = <K extends keyof HoleKnobs>(key: K, read: () => HoleKnobs[K]): HoleKnobs[K] => to.changed(hole[key], standing[key]) ? read() : standing[key]
    return {
        // First, because links compare the order of the keys too
        ...standing,
        kind: kept('kind', () => to.one('kind', hole.kind, KIND_IDS)),
        look: kept('look', () => to.pick('look', hole.look, LOOKS, 16, null)),
        ...Object.fromEntries(NUMBER_KNOBS.map((key) => [key, kept(key, () => to.step(key, hole[key], HOLE_RANGES[key]))])) as Record<NumberKnob, number>,
        ...Object.fromEntries((['bend', 'jetsOn', 'back'] as const).map((key) => [key, to.flag(key, hole[key])])) as Record<'bend' | 'jetsOn' | 'back', boolean>,
        kelvin: to.number('kelvin', hole.kelvin, KELVIN, null),
    }
}

export interface HolePreset {
    readonly id: KindId
    readonly name: string
    readonly seed: number
    readonly hole: HoleKnobs
    readonly colors: readonly string[]
    readonly pose: Seeded['pose']
}
export const HOLE_PRESETS: readonly HolePreset[] = KIND_IDS.map((id) => {
    const { name, pose: { tilt, tip, pivot } } = KINDS[id]
    return { id, name, seed: 1, hole: standingHole(id), colors: slotsOf(painted(id)[0]!), pose: { tilt: (360 - tilt) % 360, tip, pivot } }
})
export const presetWorn = (hole: HoleKnobs): HolePreset | undefined => HOLE_PRESETS.find((preset) => sameHole({ ...preset.hole, back: hole.back }, hole))

/* Planet widths from the middle, whatever the pose */
export const holeReach = (hole: HoleKnobs): number => {
    const disk = hole.look ? outerOf(hole) + BENT : 0
    return Math.max(RING_EDGE, disk, (hole.jetsOn ? hole.jets * JET_REACH : 0)) * hole.size / HOLE_WIDTH
}
export const holeBody = (hole: HoleKnobs): HostBody => ({ radius: (hole.look ? outerOf(hole) : RING_EDGE) * hole.size / HOLE_WIDTH, turns: -1 })
/* Planet widths from the middle to where a ring's far side shows, since light bends by about 2 ÷ b. `lean`: the sine of its pitch. */
export const archOf = ({ size }: HoleKnobs, outer: number, lean: number): number => {
    const scale = HOLE_WIDTH / size
    const [up, back] = [outer * scale * Math.abs(lean), outer * scale * Math.sqrt(1 - lean * lean)]
    return ((up + Math.sqrt(up * up + 8 * back)) / 2 + BENT) / scale
}
/* The farthest that a ring shows at any pose, measured, in planet widths */
export const bentEdge = ({ size, bend }: HoleKnobs, ring: RingSpec, host: HostBody & Pick<Host, 'pixels'>): number =>
    Math.hypot(outerEdge(ring, host), halfHeight(ring, host)) + (bend ? RING_BENT * size / HOLE_WIDTH : 0)
/* Planet widths; `tilt` and `tip` in degrees */
export const holeHalves = (hole: HoleKnobs, tilt: number, tip: number): { readonly x: number, readonly y: number } => {
    const round = holeReach({ ...hole, jetsOn: false })
    const [turn, lean] = [tilt * Math.PI / 180, Math.cos(tip * Math.PI / 180)]
    const along = (share: number): number => hole.jetsOn ? Math.max(round, hole.jets * hole.size / HOLE_WIDTH * (Math.abs(share) * lean + LOBE)) : round
    return { x: along(Math.sin(turn)), y: along(Math.cos(turn)) }
}

/* Seconds in one loop at Rotation 0.1 */
export const loopSeconds = ({ kind, look }: HoleKnobs): number => {
    const { cycleSeconds, cycles } = specOf(kind, look)
    return cycleSeconds * cycles
}
export const unusedSlots = ({ look, jetsOn }: HoleKnobs): readonly number[] =>
    SLOTS.flatMap((_, slot) => (slot === 8 ? false : slot < 8 ? look === null : !jetsOn) ? [slot] : [])
