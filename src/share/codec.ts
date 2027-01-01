import { CHROMATIC_ABERRATION_ID, CHROMATIC_ABERRATION_VERSION, canonicalChromaticAberration } from '../export/effects'
import { openingFrames, openingZoom } from '../export/openingZoom'
import { EXPORT_SCALES, type SceneRecipeV3 } from '../export/types'
import { ditherModeOf, lightsOf, withLights } from '../export/sceneLook'
import { defaultAtmosphere } from '../tsl/atmosphereSpec'
import { ASH_LIMITS, ashName, ashOverrides, seededAsh, type AshSettings } from '../tsl/ashSpec'
import {
    DEFAULT_DITHER, DEFAULT_FALLOFF, DEFAULT_FOCUS, DEFAULT_KNOBS, DEFAULT_LOOK, DITHER_MODES, KNOB_LIMITS, LIGHT_LIMITS, MAX_LIGHTS, MAX_RINGS, RING_LIMITS, SCENE_RANGES,
    TILT_LIMITS, isStarType, tipLimits, type DitherMode, type PlanetKnobs, type PlanetLook,
} from '../tsl/settings'
import type { RingClock } from '../tsl/ring/common'
import { seededRing } from '../tsl/ring/seeded'
import { CURVED_KEYS, CURVES, EVERYONE, RING_UNITS, STYLE_IDS as RING_STYLES, isDisk, type CurvedKey, type RingSpec, type Swatches } from '../tsl/ring/spec'
import type { PlanetTypeId } from '../tsl/values'
import { BEAM_IDS, DEFAULT_PULSAR, NUMBER_KNOBS, RANGES, STYLE_IDS, UNITS, type PulsarKnobs } from '../tsl/pulsar/spec'
import { DEFAULT_GAS, GAS_KEYS, GAS_RANGES, GAS_UNITS, isPoleSides, type GasKnobs } from '../tsl/planets/gasGiantSpec'
import { CAP_KINDS, GROUND_LOOKS, GROWTHS, MOST_KINDS, SIZE_LIMITS, THICKNESS_LIMITS, floraKnob, floraOf, seededFlora, type Flora } from '../tsl/planets/fungalSpec'
import { DISK_KNOBS, DISK_LOOK_IDS, type DiskDetails } from '../tsl/disk/spec'
import { BUDDY_IDS, NO_BUDDY, type BuddyKnobs } from '../tsl/star/buddy'
import type { HoleKnobs } from '../tsl/blackHole/choice'
import { holeCode } from '../tsl/blackHole/code'
import { rollGroup } from '../tsl/group/roll'
import type { System } from '../tsl/group/system'
import { openingFor, systemCode } from '../tsl/group/systems'
import { wrapDegrees } from '../tsl/star/choice'
import { choiceKnob, isSeeded, keptChoice, modelOf, restingColors, type AnyChoice } from '../tsl/star/family'
import { linkFields, passShades, passStepped, same, seedField, steps } from './fields'
import { FACTS, SHARE_TYPES } from './planets'
import { MAX_STORED, coarse, createReader, createWriter, type Stream } from './stream'

interface World {
    recipe: SceneRecipeV3
    speed: number
    aberration: boolean
}

/* Canvas, center, and export settings don't travel, and the aberration toggle overrides the recipe's effects */
export interface LiveWorld extends World { framed: false }

/* Dither, aberration, and phase are the recipe's; no aberration effect means none. livePhase is the live view's, at speed 0. */
export interface FramedWorld extends World { framed: true, livePhase: number, liveDither: DitherMode }

export type SharedWorld = LiveWorld | FramedWorld

export class ShareLinkError extends Error {
    constructor(readonly detail: string) {
        super("That link is incomplete or damaged, so its planet can't be rebuilt.")
        this.name = 'ShareLinkError'
    }
}

const VERSION = 2
// 15-bit colors
const COARSE = 3
const BASES = ['transparent', 'solid', 'gradient'] as const
const DIRECTIONS = ['forward', 'reverse', 'ping-pong'] as const
const PIXEL_PRESETS = [32, 64, 128, 256, 512, 1024, 2048]
const WHITE = 0xffffff
const MORE_TYPES = 15
// Mirrors MAX_EXPORT_PIXELS in recipe.ts
const MAX_CANVAS_PIXELS = 268_435_456
const RANDOM_PRESSES = 64

// x and y within ±16,384 ten-thousandths; lightMore carries the rest
interface FlatLight { x: number, y: number, color: number, intensity: number, focus: number, on: boolean }
// Per light: what x and y reach past FlatLight's range, then falloff in hundredths
type LightMore = readonly [number, number, number]
// Curved values in RING_UNITS steps, angles in whole degrees
type FlatRing = Record<CurvedKey | 'style' | 'roll' | 'pitch' | 'seed' | 'shape' | 'shift', number> & { on: boolean, shadow: boolean, equatorial: boolean, colors: number[], disk: DiskDetails | undefined, circles: string | undefined }
interface FlatStars { seed: number, density: number, brightness: number, size: number, special: number }
interface FlatFrame {
    width: number, height: number, x: number, y: number, zoom: number, animationZoom: number, count: number, columns: number, margin: number
    start: number, end: number, direction: number, fps: number, live: number
    dither: number, aberration: boolean
}

// Whole steps of each control; settings the type ignores sit at their defaults
interface Flat {
    version: number
    type: PlanetTypeId
    seed: number
    // Passes ahead of the groups, since a star's defaults depend on it
    star: AnyChoice | undefined
    // `star` is then its first star's
    group: System | null
    pixels: number
    tilt: number
    // Twentieths
    speed: number
    // Ten-thousandths, as are positions and the backdrop's decimals
    phase: number
    ringClock: RingClock
    scale: number
    detail: number
    // Hundredths, or -1 to follow the seed
    cover: number
    ringRoll: number
    ringPitch: number
    // Whole degrees
    tip: number
    pivot: number
    atmosphere: boolean
    ash: AshSettings
    flora: Flora | undefined
    hole: HoleKnobs | undefined
    // The pulsar's style and beam indexes, then each of NUMBER_KNOBS in link steps
    pulsar: readonly number[]
    gas: readonly number[]
    // One bit per layer
    hidden: number
    colors: readonly number[]
    // Null on self-lit types
    lights: readonly FlatLight[] | null
    // Empty when no light needs it, so most links skip it
    lightMore: readonly LightMore[]
    // The live view's look; the frame holds the export's
    dither: number
    aberration: boolean
    drama: number
    tint: number
    highlight: number
    backdrop: { base: number, color: number, gradient: number, stars: FlatStars | null }
    frame: FlatFrame | null
    rings: FlatRing[]
    buddy: BuddyKnobs
}

// A black hole's gas colors
const TRUE_SLOTS = 6
const ANGLES = ['ringRoll', 'ringPitch', 'tip', 'pivot'] as const

const tenThousandths = (value: number, range: readonly [number, number] = SCENE_RANGES.decimal): number => steps(value, 1e4, range)
// The rings repeat over 20 loops
const ringSteps = (value: number): number => tenThousandths(value, [0, 20]) % 200_000
const degrees = (knobs: PlanetKnobs, key: typeof ANGLES[number]): number => steps(knobs[key], 1, KNOB_LIMITS[key])
const flatLook = ({ drama, tintStrength, highlight }: PlanetLook): Pick<Flat, 'drama' | 'tint' | 'highlight'> =>
    ({ drama: steps(drama, 100, [0, 1]), tint: steps(tintStrength, 100, [0, 1]), highlight: steps(highlight, 100, [0, 1]) })

const flatPulsar = (knobs: PulsarKnobs): number[] => [
    STYLE_IDS.indexOf(knobs.style), BEAM_IDS.indexOf(knobs.beams), ...NUMBER_KNOBS.map((key) => steps(knobs[key], UNITS[key], RANGES[key].slice(0, 2) as [number, number])),
]
const DEFAULT_PULSAR_FLAT = flatPulsar(DEFAULT_PULSAR)
const pulsarOf = (flat: readonly number[]): PulsarKnobs => ({
    style: STYLE_IDS[flat[0]!]!, beams: BEAM_IDS[flat[1]!]!,
    ...Object.fromEntries(NUMBER_KNOBS.map((key, index) => [key, flat[index + 2]! / UNITS[key] + 0])) as Omit<PulsarKnobs, 'style' | 'beams'>,
})

const flatRing = (ring: RingSpec): FlatRing => ({
    ...Object.fromEntries(CURVED_KEYS.map((key) => [key, steps(ring[key], RING_UNITS, RING_LIMITS[key])])) as Record<CurvedKey, number>,
    shape: steps(ring.shape, RING_UNITS, RING_LIMITS.shape),
    style: RING_STYLES.indexOf(ring.style), on: ring.on, shadow: ring.shadow, equatorial: ring.equatorial,
    roll: steps(ring.roll, 1, RING_LIMITS.roll) % 360, pitch: steps(ring.pitch, 1, RING_LIMITS.pitch), seed: steps(ring.seed, 1, RING_LIMITS.seed),
    colors: ring.colors.map(packColor), disk: ring.disk, circles: ring.circles, shift: ringSteps(ring.shift ?? 0),
})
const flatGas = (knobs: GasKnobs): number[] => {
    if (!isPoleSides(knobs.poleSides)) throw new RangeError(`${knobs.poleSides} is not a cap shape`)
    return GAS_KEYS.map((key) => steps(knobs[key], GAS_UNITS[key], GAS_RANGES[key].slice(0, 2) as [number, number]))
}
const DEFAULT_GAS_FLAT = flatGas(DEFAULT_GAS)
const gasOf = (flat: readonly number[]): GasKnobs => {
    const gas = Object.fromEntries(GAS_KEYS.map((key, index) => [key, flat[index]! / GAS_UNITS[key] + 0])) as unknown as GasKnobs
    if (!isPoleSides(gas.poleSides)) throw new RangeError(`${gas.poleSides} is not a cap shape`)
    return gas
}

const ringOf = (flat: FlatRing): RingSpec => {
    const style = RING_STYLES[flat.style]
    if (!style) throw new RangeError('unknown ring style')
    const { disk, circles, shift } = flat
    return {
        ...(disk && { disk }), ...(circles && { circles }), ...(shift && { shift: shift / 1e4 }),
        style, shape: flat.shape / RING_UNITS, on: flat.on, shadow: flat.shadow, equatorial: flat.equatorial, roll: flat.roll, pitch: flat.pitch, seed: flat.seed,
        ...Object.fromEntries(CURVED_KEYS.map((key) => [key, flat[key] / RING_UNITS + 0])) as Record<CurvedKey, number>,
        colors: flat.colors.map(hexColor) as unknown as Swatches,
    }
}

type Cast = Pick<Flat, 'star' | 'group'>
const NOBODY: Cast = { star: undefined, group: null }
const passStar = (io: Stream, type: PlanetTypeId, seed: number, { star, group }: Cast = NOBODY): Cast => {
    if (!isStarType(type)) return NOBODY
    const { seeded, fields } = modelOf(type)
    const choice = group ? seeded : star ?? seeded
    const edited = !isSeeded(type, choice)
    const rolled = rollGroup(seed) !== null
    const standing = (): System | null => openingFor(type, seed, seeded)?.system ?? null
    const cast = (system: System | null): Cast => ({ star: system?.bodies[0]!.choice ?? seeded, group: system })
    if (!io.flag(edited || (group ? !rolled || !same(group, standing()) : rolled))) return cast(standing())
    if (io.flag(edited)) return { star: fields(linkFields(io), seed, choice), group: null }
    return cast(!rolled || io.flag(group !== null) ? systemCode().systemFields(linkFields(io), type, seed, group ?? undefined) : null)
}

// The knobs as a link reads them back, so the automatic zoom is worked out on the same values both ways
const linkedKnobs = (type: PlanetTypeId, knobs: PlanetKnobs | undefined, { star, group }: Cast): PlanetKnobs | undefined => group ? systemCode().groupKnobs(group, (knobs!.rings ?? []).map((ring) => ringOf(flatRing(ring))), knobs!) : knobs && {
    ...knobs,
    ...(knobs.pulsar && { pulsar: pulsarOf(flatPulsar(knobs.pulsar)) }),
    ...(knobs.rings && { rings: knobs.rings.map((ring) => ringOf(flatRing(ring))) }),
    ...(knobs.gas && { gas: gasOf(flatGas(knobs.gas)) }),
    ...choiceKnob(type, star),
}

const DEFAULT_FRAME: Omit<FlatFrame, 'count' | 'columns'> = {
    width: 1920, height: 1080, x: 5000, y: 5000, zoom: 0, animationZoom: 0, margin: 0,
    start: 0, end: 10_000, direction: 0, fps: 12, live: 0, dither: 0, aberration: false,
}
const frameFor = (type: PlanetTypeId): FlatFrame => {
    const { frameCount: count, columns } = openingFrames(type)
    return { ...DEFAULT_FRAME, count, columns }
}

const defaultsFor = (version: number, type: PlanetTypeId, seed: number, { star, group }: Cast): Flat => {
    if (version !== VERSION && version !== COARSE) throw new RangeError('unknown version')
    const { standingLight, defaultColors, standingTilt, standingRings, startingKnobs } = FACTS
    const standing = standingLight(type)
    const starting = startingKnobs(type, seed, star)
    const pose = group ? systemCode().castOf(group).pose : null
    return {
        version, type, seed, star, group, pixels: 100, tilt: standingTilt(type, seed, star), speed: steps(starting.speed, 20, [-2, 2]), phase: 0, ringClock: [0, 0],
        ...DEFAULT_KNOBS, scale: steps(starting.scale, 100, KNOB_LIMITS.scale), detail: starting.detail, tip: starting.tip, pivot: starting.pivot, cover: -1,
        atmosphere: starting.atmosphere,
        ash: seededAsh(type, seed),
        flora: type === 'fungal' ? seededFlora(seed) : undefined,
        hole: type === 'blackHole' ? holeCode().seededHole(seed).hole : undefined,
        pulsar: starting.pulsar ? flatPulsar(starting.pulsar) : DEFAULT_PULSAR_FLAT, gas: starting.gas ? flatGas(starting.gas) : DEFAULT_GAS_FLAT, hidden: 0,
        colors: defaultColors(type, seed, star),
        lights: standing && [{ x: standing[0], y: standing[1], color: WHITE, intensity: 100, focus: DEFAULT_FOCUS, on: true }],
        lightMore: [],
        dither: DITHER_MODES.indexOf(DEFAULT_DITHER), aberration: true, ...flatLook(DEFAULT_LOOK),
        backdrop: { base: 0, color: 0, gradient: 0, stars: { seed, density: 10_000, brightness: 10_000, size: 10_000, special: 5000 } },
        frame: null,
        rings: standingRings(type, seed, star).map(flatRing),
        buddy: NO_BUDDY,
        ...(pose && { tilt: wrapDegrees(pose.tilt), tip: pose.tip, pivot: wrapDegrees(-pose.pivot), scale: 100, detail: 0, rings: systemCode().standingRings(group!).map(flatRing) }),
    }
}

const { rings: _rings, ash: _ash, flora: _flora, star: _star, dead: _dead, hole: _hole, buddy: _buddy, group: _group, ...PLAIN_KNOBS } = DEFAULT_KNOBS
const FIXED_KNOBS = {
    ...PLAIN_KNOBS, scale: steps(DEFAULT_KNOBS.scale, 100, KNOB_LIMITS.scale), cover: -1, pulsar: DEFAULT_PULSAR_FLAT, gas: DEFAULT_GAS_FLAT,
} satisfies Partial<Flat>

type NumberKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T]

const optional = <T extends Record<K, number>, K extends NumberKey<T>>(
    io: Stream, target: T, base: T, key: K, min: number, max: number,
): void => {
    if (io.flag(target[key] !== base[key])) (target as Record<K, number>)[key] = io.range(target[key], min, max)
}

export const typeField = (io: Stream, code: number): number => {
    const low = io.range(Math.min(code, MORE_TYPES), 0, MORE_TYPES)
    return low < MORE_TYPES ? low : io.range(code, MORE_TYPES, MORE_TYPES + 255)
}

// 2 ** 24 is about ±1,678, past the ±1,000 of SCENE_RANGES.
const decimal = (io: Stream, value: number): number => io.flag(value >= 0 && value <= 10_000)
    ? io.range(value, 0, 10_000)
    : io.range(value, -(2 ** 24), 2 ** 24 - 1)

const optionalDecimal = <T extends Record<K, number>, K extends NumberKey<T>>(io: Stream, target: T, base: T, key: K): void => {
    if (io.flag(target[key] !== base[key])) (target as Record<K, number>)[key] = decimal(io, target[key])
}

const PALETTE_EDITS = 0
const PALETTE_RANDOM = 1
const PALETTE_FULL = 2

// The shortest spelling, with ties going to the earlier one so that equal palettes always match.
const paletteSpelling = ({ type, seed, star, colors }: Flat, defaults: readonly number[]): { kind: number, press: number } => {
    const editBits = (from: readonly number[]): number => {
        const edits = colors.filter((color, index) => color !== from[index]).length
        return edits === 0 ? 0 : colors.length + 24 * edits
    }
    let best = { kind: PALETTE_EDITS, press: 1 }
    let bestBits = editBits(defaults)
    const offer = (kind: number, press: number, bits: number): void => {
        if (bits < bestBits) [best, bestBits] = [{ kind, press }, bits]
    }
    FACTS.randomPalettes(type, seed, RANDOM_PRESSES, star).forEach((palette, index) => { offer(PALETTE_RANDOM, index + 1, 7 + editBits(palette)) })
    offer(PALETTE_FULL, 1, 24 * colors.length)
    return best
}

const passPalette = (io: Stream, flat: Flat, base: Flat): void => {
    const { colors } = flat
    const spelling = io.reading ? { kind: 0, press: 1 } : paletteSpelling(flat, base.colors)
    const kind = io.range(spelling.kind, PALETTE_EDITS, PALETTE_FULL)
    const color = (index: number): number => io.color(colors[index]!)
    if (kind === PALETTE_FULL) {
        flat.colors = colors.map((_, index) => color(index))
        return
    }
    const from = kind === PALETTE_EDITS ? base.colors
        : FACTS.randomPalettes(flat.type, flat.seed, io.range(spelling.press, 1, RANDOM_PRESSES), flat.star).at(-1)!
    const edited = kind === PALETTE_EDITS || io.flag(colors.some((value, index) => value !== from[index]))
    const slots = from.map((value, index) => edited && io.flag(colors[index] !== value))
    flat.colors = from.map((value, index) => slots[index] ? color(index) : value)
}

const passLights = (io: Stream, flat: Flat, base: Flat): void => {
    if (!base.lights) throw new RangeError('lights on a self-lit type')
    const standing = base.lights[0]!
    const { lights } = flat
    const count = io.range(lights!.length, 0, MAX_LIGHTS)
    flat.lights = Array.from({ length: count }, (_, index) => {
        const light = { ...(io.reading ? standing : lights![index]!) }
        if (index > 0 || io.flag(light.x !== standing.x || light.y !== standing.y)) {
            light.x = io.range(light.x, -16_384, 16_383)
            light.y = io.range(light.y, -16_384, 16_383)
        }
        optional(io, light, standing, 'color', 0, WHITE)
        optional(io, light, standing, 'intensity', 0, 300)
        optional(io, light, standing, 'focus', 0, 100)
        light.on = !io.flag(!light.on)
        return light
    })
}

const NEAR = [-16_384, 16_383] as const
const FAR = 10_000_000
const DEFAULT_FALLOFF_STEPS = Math.round(DEFAULT_FALLOFF * 100)

const passLightMore = (io: Stream, flat: Flat): void => {
    if (!flat.lights) throw new RangeError('lights on a self-lit type')
    flat.lightMore = flat.lights.map((_, index) => {
        const [x, y, falloff] = io.reading ? [0, 0, DEFAULT_FALLOFF_STEPS] : flat.lightMore[index]!
        const far = io.flag(x !== 0 || y !== 0)
        return [
            far ? io.range(x, -FAR, FAR) : 0, far ? io.range(y, -FAR, FAR) : 0,
            io.flag(falloff !== DEFAULT_FALLOFF_STEPS) ? io.range(falloff, ...LIGHT_LIMITS.falloff.map((limit) => limit * 100) as [number, number]) : DEFAULT_FALLOFF_STEPS,
        ]
    })
}

const passBackdrop = (io: Stream, flat: Flat, base: Flat): void => {
    const backdrop = { ...flat.backdrop }
    backdrop.base = io.range(backdrop.base, 0, BASES.length - 1)
    if (BASES[backdrop.base] === 'solid') backdrop.color = io.color(backdrop.color)
    if (BASES[backdrop.base] === 'gradient') optional(io, backdrop, base.backdrop, 'gradient', 0, 10_000)
    const defaults = base.backdrop.stars!
    if (io.flag(backdrop.stars !== null)) {
        const stars = { ...backdrop.stars! }
        if (io.flag(stars.seed !== defaults.seed)) stars.seed = seedField(io, stars.seed)
        if (io.flag((['density', 'brightness', 'size', 'special'] as const).some((key) => stars[key] !== defaults[key]))) {
            optional(io, stars, defaults, 'density', 0, 20_000)
            optional(io, stars, defaults, 'brightness', 0, 20_000)
            optional(io, stars, defaults, 'size', 2500, 40_000)
            optional(io, stars, defaults, 'special', 0, 10_000)
        }
        backdrop.stars = stars
    } else backdrop.stars = null
    flat.backdrop = backdrop
}

const passFrame = (io: Stream, flat: Flat): void => {
    const standing = frameFor(flat.type)
    const frame = { ...flat.frame ?? standing }
    frame.width = io.range(frame.width, 1, 32_768)
    frame.height = io.range(frame.height, 1, 32_768)
    if (frame.width * frame.height > MAX_CANVAS_PIXELS) throw new RangeError('canvas too large')
    optionalDecimal(io, frame, standing, 'x')
    optionalDecimal(io, frame, standing, 'y')
    // zoom 0 means automatic; a picked zoom is its place in EXPORT_SCALES plus 1.
    optional(io, frame, standing, 'zoom', 0, EXPORT_SCALES.length)
    optional(io, frame, standing, 'animationZoom', 0, EXPORT_SCALES.length - 1)
    optional(io, frame, standing, 'count', 1, 4096)
    optional(io, frame, standing, 'columns', 1, 4096)
    optional(io, frame, standing, 'margin', 0, 4096)
    optionalDecimal(io, frame, standing, 'start')
    optionalDecimal(io, frame, standing, 'end')
    optional(io, frame, standing, 'direction', 0, DIRECTIONS.length - 1)
    optional(io, frame, standing, 'fps', 1, 100)
    optionalDecimal(io, frame, standing, 'live')
    // Relative to the live look, whose group passes first
    frame.dither = io.flag(frame.dither !== flat.dither) ? io.range(frame.dither, 0, DITHER_MODES.length - 1) : flat.dither
    frame.aberration = io.flag(frame.aberration !== flat.aberration) !== flat.aberration
    flat.frame = frame
}

// Room for styles yet to come, so adding one keeps every link's bits
const RING_STYLE_SLOTS = 15
// A group's rings keep Shape to hundredths, as its slider does
const SHAPE_STEP = RING_UNITS / 100

const passRings = (io: Stream, flat: Flat, standing: Flat): void => {
    if (!FACTS.ringHost(flat.type)) throw new RangeError('rings on a type without them')
    const count = io.range(flat.rings.length, 0, MAX_RINGS)
    const { group } = flat
    if (group) {
        const places = [...group.bodies.map(({ id }) => id), EVERYONE]
        flat.rings = Array.from({ length: count }, (_, index) => {
            const [ring, base] = [flat.rings[index], standing.rings[index]]
            const usual = places.indexOf(base?.circles ?? places[0]!)
            const place = io.flag((ring?.circles ?? places[usual]) !== places[usual]) ? io.range(places.indexOf(ring?.circles ?? ''), 0, places.length - 1) : usual
            const host = group.bodies[place] ?? group.bodies[0]!
            const from = base && place === usual ? base : flatRing(seededRing(host.seed, index, restingColors(host), host.type))
            const passed = passRing(io, ring, { ...from, circles: places[place], shift: 0 }, true)
            passed.shift = io.flag(passed.shift !== 0) ? io.range(passed.shift, 0, 199_999) : 0
            return passed
        })
        if (systemCode().settleRings(group, flat.rings.map(ringOf)).length < count) throw new RangeError('more than one Disk on a star')
        return
    }
    const fallback = flatRing(seededRing(flat.seed, 0, FACTS.defaultColors(flat.type, flat.seed).map(hexColor), flat.type))
    flat.rings = Array.from({ length: count }, (_, index) =>
        passRing(io, flat.rings[index], standing.rings[index] ?? fallback))
    if (flat.rings.filter(({ disk }) => disk).length > 1) throw new RangeError('more than one Disk')
    if (flat.type === 'blackHole' && flat.rings.map(ringOf).some(isDisk)) throw new RangeError('a Disk around a black hole')
}

const passDisk = (io: Stream, value: DiskDetails | undefined, base: DiskDetails | undefined): DiskDetails => {
    const disk = value ?? base ?? { look: DISK_LOOK_IDS[0]!, arms: 0, gaps: 0, planets: 0 }
    if (!io.flag(JSON.stringify(disk) !== JSON.stringify(base))) return disk
    const look = linkFields(io).pick('look', disk.look, DISK_LOOK_IDS, 16, null)
    if (!look) throw new RangeError('a Disk without a Look')
    return {
        look, arms: passStepped(io, disk.arms, DISK_KNOBS.arms.range),
        gaps: passStepped(io, disk.gaps, DISK_KNOBS.gaps.range), planets: passStepped(io, disk.planets, DISK_KNOBS.planets.range),
    }
}

/* A slider's position takes half the room of its value */
const passPlaced = (io: Stream, value: number, base: number, key: CurvedKey): number => {
    if (!io.flag(value !== base)) return base
    const { read, place } = CURVES[key]
    const valueAt = (position: number): number => Math.round(read(position) * RING_UNITS) + 0
    const position = io.reading ? 0 : place(value / RING_UNITS)
    const [low, high] = RING_LIMITS[key]
    return io.flag(!io.reading && valueAt(position) === value) ? valueAt(io.range(position, low < 0 ? -1000 : 0, 1000)) : io.range(value, Math.round(low * RING_UNITS), Math.round(high * RING_UNITS))
}

const passRing = (io: Stream, value: FlatRing | undefined, base: FlatRing, grouped = false): FlatRing => {
    const ring = { ...(io.reading ? base : value!) }
    ring.colors = [...ring.colors]
    ring.style = io.range(ring.style, 0, RING_STYLE_SLOTS)
    ring.on = !io.flag(!ring.on)
    ring.shadow = !io.flag(!ring.shadow)
    ring.equatorial = io.flag(ring.equatorial !== base.equatorial) !== base.equatorial
    for (const key of CURVED_KEYS) {
        const [low, high] = RING_LIMITS[key]
        if (grouped) ring[key] = passPlaced(io, ring[key], base[key], key)
        else optional(io, ring, base, key, Math.round(low * RING_UNITS), Math.round(high * RING_UNITS))
    }
    optional(io, ring, base, 'roll', 0, 359)
    optional(io, ring, base, 'pitch', ...RING_LIMITS.pitch)
    optional(io, ring, base, 'seed', ...RING_LIMITS.seed)
    if (io.flag(ring.colors.some((color, index) => color !== base.colors[index]))) {
        ring.colors = grouped ? [...passShades(io, ring.colors, base.colors)] : ring.colors.map((color, index) => io.flag(color !== base.colors[index]) ? io.color(color) : base.colors[index]!)
    }
    if (grouped) {
        const [shape, usual] = [ring.shape, base.shape].map((value) => Math.round(value / SHAPE_STEP)) as [number, number]
        if (io.flag(shape !== usual)) ring.shape = io.range(shape, 0, 100) * SHAPE_STEP
    } else optional(io, ring, base, 'shape', 0, RING_UNITS)
    ring.disk = RING_STYLES[ring.style] === 'disk' ? passDisk(io, ring.disk, base.disk) : undefined
    return ring
}

const passPulsar = (io: Stream, flat: Flat, base: Flat): void => {
    const pulsar = [...flat.pulsar]
    const limits = [[0, STYLE_IDS.length - 1], [0, BEAM_IDS.length - 1], ...NUMBER_KNOBS.map((key) => [RANGES[key][0] * UNITS[key], RANGES[key][1] * UNITS[key]].map(Math.round))]
    limits.forEach(([low, high], index) => {
        if (io.flag(pulsar[index] !== base.pulsar[index])) pulsar[index] = io.range(pulsar[index]!, low!, high!)
    })
    flat.pulsar = pulsar
}

const passGas = (io: Stream, flat: Flat, base: Flat): void => {
    if (flat.type !== 'gasGiant1') throw new RangeError('gas knobs on another type')
    const gas = [...flat.gas]
    GAS_KEYS.forEach((key, index) => {
        const [low, high] = GAS_RANGES[key]
        if (io.flag(gas[index] !== base.gas[index])) gas[index] = io.range(gas[index]!, Math.round(low * GAS_UNITS[key]), Math.round(high * GAS_UNITS[key]))
    })
    gasOf(gas)
    flat.gas = gas
}

const passAtmosphere = (io: Stream, flat: Flat, base: Flat): void => {
    if (!FACTS.atmosphereHost(flat.type)) throw new RangeError('atmosphere on a type without one')
    // Present only when flipped from the seeded base
    if (io.reading) flat.atmosphere = !base.atmosphere
}

interface Group {
    keys: readonly (keyof Flat)[]
    pass: (io: Stream, flat: Flat, base: Flat) => void
}

const GROUPS: readonly Group[] = [
    { keys: ['pixels'], pass: (io, flat) => {
        const preset = PIXEL_PRESETS.indexOf(flat.pixels)
        flat.pixels = io.flag(preset >= 0)
            ? PIXEL_PRESETS[io.range(preset, 0, PIXEL_PRESETS.length - 1)]!
            : io.range(flat.pixels, 12, 2048)
    } },
    { keys: ['tilt'], pass: (io, flat) => { flat.tilt = io.range(flat.tilt, ...TILT_LIMITS) } },
    { keys: ['speed', 'phase'], pass: (io, flat, base) => {
        optional(io, flat, base, 'speed', -40, 40)
        optionalDecimal(io, flat, base, 'phase')
    } },
    { keys: ['scale', 'detail', 'cover'], pass: (io, flat, base) => {
        optional(io, flat, base, 'scale', 33, 300)
        optional(io, flat, base, 'detail', ...KNOB_LIMITS.detail)
        optional(io, flat, base, 'cover', 0, 100)
    } },
    { keys: ['colors'], pass: passPalette },
    { keys: ['lights'], pass: passLights },
    { keys: ['dither', 'aberration', 'drama', 'tint', 'highlight'], pass: (io, flat, base) => {
        optional(io, flat, base, 'dither', 0, DITHER_MODES.length - 1)
        flat.aberration = !io.flag(!flat.aberration)
        optional(io, flat, base, 'drama', 0, 100)
        optional(io, flat, base, 'tint', 0, 100)
        optional(io, flat, base, 'highlight', 0, 100)
    } },
    { keys: ['backdrop'], pass: passBackdrop },
    { keys: ANGLES, pass: (io, flat, base) => {
        for (const key of ANGLES) {
            const [low, high] = KNOB_LIMITS[key]
            optional(io, flat, base, key, low, high)
        }
    } },
    { keys: ['hidden'], pass: (io, flat) => { flat.hidden = io.range(flat.hidden, 0, 2 ** FACTS.layerNames(flat.type).length - 1) } },
    { keys: ['frame'], pass: passFrame },
    { keys: ['pulsar'], pass: passPulsar },
    { keys: ['rings'], pass: passRings },
    { keys: ['gas'], pass: passGas },
    { keys: ['lightMore'], pass: passLightMore },
    { keys: ['atmosphere'], pass: passAtmosphere },
    { keys: ['ash'], pass: (io, flat) => {
        if (!ashName(flat.type)) throw new RangeError('ash on a type without vents')
        flat.ash = {
            on: io.flag(flat.ash.on),
            amount: io.range(steps(flat.ash.amount, 100, ASH_LIMITS.amount), 0, 100) / 100,
            count: io.range(flat.ash.count, ...ASH_LIMITS.count),
            height: io.range(steps(flat.ash.height, 100, ASH_LIMITS.height), 5, 30) / 100,
            hidden: io.flag(flat.ash.hidden),
        }
    } },
    { keys: ['ringClock'], pass: (io, flat) => {
        if (!isStarType(flat.type)) throw new RangeError('a ring clock on a planet')
        flat.ringClock = [io.range(flat.ringClock[0], 0, 199_999), io.range(flat.ringClock[1], 0, 199_999)]
    } },
    { keys: ['buddy'], pass: (io, flat) => {
        if (!isStarType(flat.type)) throw new RangeError('a scale buddy on a planet')
        const { flag, pick } = linkFields(io)
        const { on, pick: picked, exported } = flat.buddy
        flat.buddy = { on: flag('on', on), pick: pick('pick', picked, BUDDY_IDS, 16, null), exported: flag('exported', exported) }
    } },
    { keys: ['flora'], pass: (io, flat) => {
        if (!flat.flora) throw new RangeError('caps on another type')
        const { caps, kinds, size, growth, thickness, ground, haze } = flat.flora
        const { pick } = linkFields(io)
        const count = io.range(kinds.length, 1, MOST_KINDS)
        const passed = Array.from({ length: count }, (_, i) => pick('kinds', kinds[i] ?? CAP_KINDS[0], CAP_KINDS, 32, CAP_KINDS[0]))
        flat.flora = {
            caps: io.range(steps(caps, 100, [0, 1]), 0, 100) / 100,
            kinds: [...new Set(passed)],
            size: io.range(steps(size, 100, SIZE_LIMITS), 25, 150) / 100,
            growth: GROWTHS[io.range(GROWTHS.indexOf(growth), 0, GROWTHS.length - 1)]!,
            thickness: io.range(steps(thickness, 100, THICKNESS_LIMITS), 50, 400) / 100,
            ground: pick('ground', ground, GROUND_LOOKS, 16, GROUND_LOOKS[0]),
            haze: io.range(steps(haze, 100, [0, 1]), 0, 100) / 100,
        }
    } },
    { keys: ['hole'], pass: (io, flat, base) => {
        if (!flat.hole) throw new RangeError('a hole on another type')
        flat.hole = holeCode().holeFields(linkFields(io), base.hole!, flat.hole)
    } },
]

// Fixed sizes: a slot with no group yet still takes its bit.
const FIRST_BLOCK = 8
const NEXT_BLOCK = 3

const passGroups = (io: Stream, flat: Flat, base: Flat): void => {
    const changed = GROUPS.map(({ keys }) => keys.some((key) => JSON.stringify(flat[key]) !== JSON.stringify(base[key])))
    const present: Group[] = []
    let start = 0
    while (io.flag(changed.includes(true, start))) {
        const end = start + (start === 0 ? FIRST_BLOCK : NEXT_BLOCK)
        for (; start < end; start += 1) {
            if (!io.flag(changed[start] ?? false)) continue
            const group = GROUPS[start]
            if (!group) throw new RangeError('unknown group')
            present.push(group)
        }
    }
    for (const { pass } of present) pass(io, flat, base)
}

const packColor = (color: string): number => {
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new RangeError(`${color} is not a color`)
    return Number.parseInt(color.slice(1), 16)
}
const hexColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`

const near = (value: number): number => Math.min(NEAR[1], Math.max(NEAR[0], value))

const flattenLights = (recipe: SceneRecipeV3): Pick<Flat, 'lights' | 'lightMore'> | null => {
    const lights = lightsOf(recipe)
    if (!lights) return null
    const flat = lights.map(({ position, color, intensity, focus, falloff, on }) => {
        const [x, y] = position.map((value) => tenThousandths(value, SCENE_RANGES.lightPosition)) as [number, number]
        return {
            light: {
                x: near(x), y: near(y), color: packColor(color),
                intensity: steps(intensity, 100, LIGHT_LIMITS.intensity), focus: steps(focus, 1, LIGHT_LIMITS.focus), on,
            },
            more: [x - near(x), y - near(y), steps(falloff, 100, LIGHT_LIMITS.falloff)] as const,
        }
    })
    const plain = flat.every(({ more: [x, y, falloff] }) => x === 0 && y === 0 && falloff === DEFAULT_FALLOFF_STEPS)
    return { lights: flat.map(({ light }) => light), lightMore: plain ? [] : flat.map(({ more }) => more) }
}

const flatten = (world: SharedWorld, version: number): Flat => {
    const { recipe, speed, framed } = world
    const { layerNames, abilitiesOf, seededCover } = FACTS
    const { celestialType: type, seed, body, knobs: given, look, backdrop, canvas, effects } = recipe
    // Absent knobs are the fixed defaults, which a seeded base may not hold.
    const knobs = given ?? DEFAULT_KNOBS
    // Rounded as the link reads it back
    const cast = passStar(createWriter(), type, seed, { star: isStarType(type) ? keptChoice(type, knobs) : undefined, group: knobs.group ?? null })
    const { group } = cast
    const base = defaultsFor(version, type, seed, cast)
    const aberration = canonicalChromaticAberration(effects)
    if (effects.length > (aberration ? 1 : 0)) throw new RangeError('unknown effect')
    const { ring, scale, detail } = abilitiesOf(type)
    const ringHost = FACTS.ringHost(type)
    const atmosphereHost = FACTS.atmosphereHost(type)
    const coverless = seededCover(type, seed) === null
    const colors = recipe.palette.flat()
    const hole = base.hole && holeCode().holeFields(linkFields(createWriter()), base.hole, holeCode().holeOf(seed, knobs))
    const { stars } = backdrop
    const twentieths = steps(speed, 20, [-2, 2])
    const zoom = EXPORT_SCALES.indexOf(recipe.export.scale)
    if (framed && zoom < 0) throw new RangeError(`${recipe.export.scale} is not an export zoom`)
    return {
        ...base,
        pixels: recipe.pixels,
        tilt: steps(body.rotation, 1, TILT_LIMITS),
        speed: twentieths,
        // A spinning planet has no phase to keep, so when it was shared never changes its link
        phase: framed || twentieths === 0 ? tenThousandths(body.phase) : 0,
        ringClock: framed && body.ringClock ? [ringSteps(body.ringClock[0]), ringSteps(body.ringClock[1])] : [0, 0],
        ...(scale && !group && { scale: steps(knobs.scale, 100, KNOB_LIMITS.scale) }),
        ...(detail && !group && { detail: knobs.detail }),
        // Kept even at the seed's shown cover, which draws the same but rerolls differently.
        cover: knobs.cover === null || coverless || group ? -1 : steps(knobs.cover, 100, KNOB_LIMITS.cover),
        ...(ring && { ringRoll: degrees(knobs, 'ringRoll'), ringPitch: degrees(knobs, 'ringPitch') }),
        tip: steps(knobs.tip, 1, tipLimits(type)),
        pivot: degrees(knobs, 'pivot'),
        atmosphere: atmosphereHost ? knobs.atmosphere ?? defaultAtmosphere(type) : defaultAtmosphere(type),
        ...(ashName(type) && { ash: {
            ...base.ash, ...knobs.ash,
            amount: steps(knobs.ash?.amount ?? base.ash.amount, 100, ASH_LIMITS.amount) / 100,
            height: steps(knobs.ash?.height ?? base.ash.height, 100, ASH_LIMITS.height) / 100,
        } }),
        ...(type === 'fungal' && { flora: floraOf(seed, knobs) }),
        ...(hole && { hole }),
        ...(type === 'pulsar' && { pulsar: flatPulsar(knobs.pulsar ?? DEFAULT_PULSAR) }),
        ...(type === 'gasGiant1' && { gas: flatGas(knobs.gas ?? DEFAULT_GAS) }),
        hidden: group ? 0 : layerNames(type).reduce((mask, name, index) =>
            recipe.layers.some(({ id, visible }) => id === name && !visible) ? mask | 1 << index : mask, 0),
        // Black, as setColors in paletteSystem.ts reads a missing slot. True Color's gas follows from its temperature.
        colors: base.colors.map((color, index) => hole?.kelvin && index < TRUE_SLOTS ? color : packColor(colors[index] ?? '#000000')),
        ...(base.lights && (flattenLights(recipe) ?? { lights: base.lights, lightMore: [] })),
        dither: DITHER_MODES.indexOf(world.framed ? world.liveDither : ditherModeOf(recipe)),
        aberration: world.aberration,
        ...(look && base.lights && flatLook(look)),
        backdrop: {
            base: BASES.indexOf(backdrop.base.kind),
            color: backdrop.base.kind === 'solid' ? packColor(backdrop.base.color) : 0,
            gradient: backdrop.base.kind === 'gradient' ? tenThousandths(backdrop.base.phase, SCENE_RANGES.gradientPhase) : 0,
            stars: stars && {
                seed: stars.seed, density: tenThousandths(stars.density, SCENE_RANGES.density), brightness: tenThousandths(stars.brightness, SCENE_RANGES.brightness),
                size: tenThousandths(stars.starScale, SCENE_RANGES.starScale), special: tenThousandths(stars.specialStarMix, SCENE_RANGES.specialStarMix),
            },
        },
        rings: !ringHost ? [] : group ? systemCode().settleRings(group, knobs.rings ?? []).map(flatRing).map((ring) => ({ ...ring, shape: Math.round(ring.shape / SHAPE_STEP) * SHAPE_STEP })) : (knobs.rings ?? []).map(flatRing),
        ...(isStarType(type) && !group && knobs.buddy && { buddy: knobs.buddy }),
        frame: framed ? {
            width: canvas.width, height: canvas.height, x: tenThousandths(body.center[0]), y: tenThousandths(body.center[1]),
            zoom: recipe.export.zoomPicked || recipe.export.scale !== openingZoom(type, recipe.pixels, canvas, linkedKnobs(type, given, cast), seed) ? zoom + 1 : 0,
            animationZoom: EXPORT_SCALES.indexOf(recipe.export.animationScale ?? 1), count: recipe.export.frameCount, columns: recipe.export.columns,
            margin: recipe.export.margin, start: tenThousandths(recipe.export.startPhase), end: tenThousandths(recipe.export.endPhase),
            direction: DIRECTIONS.indexOf(recipe.export.direction), fps: steps(recipe.export.framesPerSecond, 1, [1, 100]),
            live: twentieths === 0 ? tenThousandths(world.livePhase) : 0,
            dither: DITHER_MODES.indexOf(ditherModeOf(recipe)), aberration: aberration?.enabled ?? false,
        } : null,
    }
}

const unflatten = (flat: Flat): SharedWorld => {
    const base = defaultsFor(flat.version, flat.type, flat.seed, flat)
    const differs = (...keys: (keyof Flat)[]): boolean => keys.some((key) => JSON.stringify(flat[key]) !== JSON.stringify(base[key]))
    const { stars, ...backdrop } = flat.backdrop
    const frame = flat.frame ?? frameFor(flat.type)
    const liveDither = DITHER_MODES[flat.dither]!
    const ditherMode = flat.frame ? DITHER_MODES[flat.frame.dither]! : liveDither
    const lights = flat.lights?.map(({ x, y, color, intensity, focus, on }, index) => {
        const [farX, farY, falloff] = flat.lightMore[index] ?? [0, 0, DEFAULT_FALLOFF_STEPS]
        return { position: [(x + farX) / 1e4, (y + farY) / 1e4] as const, color: hexColor(color), intensity: intensity / 100, focus, falloff: falloff / 100, on }
    }) ?? null
    const kind = BASES[backdrop.base]!
    const unlike = (...keys: (keyof typeof FIXED_KNOBS)[]): boolean => keys.some((key) => JSON.stringify(flat[key]) !== JSON.stringify(FIXED_KNOBS[key]))
    const atmoMoved = flat.atmosphere !== defaultAtmosphere(flat.type)
    const ash = ashOverrides(flat.ash, base.ash)
    const flora = flat.flora && floraKnob(flat.seed, flat.flora)
    const hole = flat.hole && holeCode().holeKnob(flat.seed, flat.hole)
    const glowing = flat.hole?.kelvin ? holeCode().trueGas(flat.hole.kelvin) : []
    const star = choiceKnob(flat.type, flat.star)
    const knobs: PlanetKnobs | undefined = flat.group ? systemCode().groupKnobs(flat.group, flat.rings.map(ringOf), flat) : star || hole || differs('buddy') || flora || flat.rings.length > 0 || atmoMoved || ash || unlike('scale', 'detail', 'cover', 'ringRoll', 'ringPitch', 'tip', 'pivot', 'pulsar', 'gas') ? {
        scale: flat.scale / 100, detail: flat.detail, cover: flat.cover < 0 ? null : flat.cover / 100,
        ringRoll: flat.ringRoll, ringPitch: flat.ringPitch, tip: flat.tip, pivot: flat.pivot,
        ...(atmoMoved && { atmosphere: flat.atmosphere }),
        ...(ash && { ash }),
        ...(flora && { flora }),
        ...(hole && { hole }),
        ...(unlike('pulsar') && { pulsar: pulsarOf(flat.pulsar) }),
        ...(flat.rings.length && { rings: flat.rings.map(ringOf) }),
        ...(unlike('gas') && { gas: gasOf(flat.gas) }),
        ...star,
        ...(differs('buddy') && { buddy: flat.buddy }),
    } : undefined
    return {
        speed: flat.speed / 20,
        aberration: flat.aberration,
        ...(flat.frame ? { framed: true, livePhase: flat.frame.live / 1e4, liveDither } : { framed: false }),
        recipe: {
            schema: 'pixelplanetsplus-scene@3',
            celestialType: flat.type,
            canvas: { width: frame.width, height: frame.height },
            body: withLights({ center: [frame.x / 1e4, frame.y / 1e4], phase: flat.phase / 1e4, rotation: flat.tilt, light: null, ...(differs('ringClock') && { ringClock: [flat.ringClock[0] / 1e4, flat.ringClock[1] / 1e4] as const }) }, lights),
            seed: flat.seed,
            pixels: flat.pixels,
            palette: [[...glowing, ...flat.colors.slice(glowing.length).map(hexColor)]],
            layers: FACTS.layerNames(flat.type).map((id, index) => ({ id, visible: (flat.hidden & 1 << index) === 0 })),
            dither: ditherMode !== 'off',
            ...(ditherMode !== 'off' && ditherMode !== DEFAULT_DITHER && { ditherMode }),
            ...(differs('drama', 'tint', 'highlight') && {
                look: { drama: flat.drama / 100, tintStrength: flat.tint / 100, highlight: flat.highlight / 100 },
            }),
            ...(knobs && { knobs }),
            backdrop: {
                base: kind === 'solid' ? { kind, color: hexColor(backdrop.color) }
                    : kind === 'gradient' ? { kind, phase: backdrop.gradient / 1e4 } : { kind },
                stars: stars && {
                    seed: stars.seed, density: stars.density / 1e4, brightness: stars.brightness / 1e4,
                    starScale: stars.size / 1e4, specialStarMix: stars.special / 1e4,
                },
            },
            export: {
                scale: frame.zoom ? EXPORT_SCALES[frame.zoom - 1]! : openingZoom(flat.type, flat.pixels, { width: frame.width, height: frame.height }, knobs, flat.seed),
                ...(frame.zoom !== 0 && { zoomPicked: true as const }),
                ...(frame.animationZoom !== 0 && { animationScale: EXPORT_SCALES[frame.animationZoom]! }), frameCount: frame.count, columns: frame.columns, margin: frame.margin,
                startPhase: frame.start / 1e4, endPhase: frame.end / 1e4, direction: DIRECTIONS[frame.direction]!, framesPerSecond: frame.fps,
                // A link's frame plays the way its Rotation turns, or at rest the way a black hole turned last
                ...((flat.speed || (flat.hole?.back ? 1 : 0)) > 0 && { counterclockwise: true as const }),
            },
            effects: [{ id: CHROMATIC_ABERRATION_ID, version: CHROMATIC_ABERRATION_VERSION, enabled: flat.frame?.aberration ?? flat.aberration, parameters: {} }],
        },
    }
}

const encode = (world: SharedWorld, version: number): string => {
    const flat = flatten(world, version)
    const writer = version === COARSE ? coarse(createWriter()) : createWriter()
    writer.range(version, 0, 7)
    typeField(writer, SHARE_TYPES.findIndex((type) => type === flat.type))
    seedField(writer, flat.seed)
    passStar(writer, flat.type, flat.seed, flat)
    passGroups(writer, flat, defaultsFor(version, flat.type, flat.seed, flat))
    return writer.finish()
}

const read = (payload: string): { readonly world: SharedWorld, readonly version: number } => {
    const plain = createReader(payload)
    const version = plain.range(0, 0, 7)
    const reader = version === COARSE ? coarse(plain) : plain
    const type = SHARE_TYPES[typeField(reader, 0)]
    if (!type) throw new RangeError('unknown type')
    const seed = seedField(reader, 0)
    const cast = passStar(reader, type, seed)
    const flat = defaultsFor(version, type, seed, cast)
    passGroups(reader, flat, defaultsFor(version, type, seed, cast))
    reader.finish()
    return { world: unflatten(flat), version }
}

/* Values snap to their control's step. Throws a RangeError for one outside its control's range. */
export const encodeShare = (world: SharedWorld): string => encode(world, VERSION)
/* What a short code can store: the payload, or one with rounded colors where that is short enough, or null */
export const storedShare = (payload: string): string | null => {
    if (payload.length <= MAX_STORED) return payload
    let rough = encode(decodeShare(payload), COARSE)
    // A rounded color can land on a standing one, which then takes no bits
    for (let next = ''; (next = encode(read(rough).world, COARSE)) !== rough;) rough = next
    return rough.length <= MAX_STORED ? rough : null
}

export const defaultWorld = (type: PlanetTypeId, seed: number): SharedWorld => {
    const group = isStarType(type) ? openingFor(type, seed, modelOf(type).seeded)?.system ?? null : null
    return unflatten(defaultsFor(VERSION, type, seed, { star: group?.bodies[0]!.choice, group }))
}

/* What decodeShare needs loaded: the type's model, and a group's code. Null when the payload can't say. */
export const sharedNeeds = (payload: string): { readonly type: PlanetTypeId, readonly group: boolean } | null => {
    try {
        const reader = createReader(payload)
        reader.range(0, 0, 7)
        const type = SHARE_TYPES[typeField(reader, 0)]
        if (!type) return null
        if (!isStarType(type)) return { type, group: false }
        const rolled = rollGroup(seedField(reader, 0)) !== null
        // Mirrors passStar
        return { type, group: !reader.flag(false) ? rolled : !reader.flag(false) && (!rolled || reader.flag(false)) }
    } catch { return null }
}

/* Throws a ShareLinkError for anything encodeShare would not have written. */
export const decodeShare = (payload: string): SharedWorld => {
    try {
        const { world, version } = read(payload)
        if (encode(world, version) !== payload) throw new RangeError('not in its shortest form')
        return world
    } catch (error) {
        throw new ShareLinkError(error instanceof Error ? error.message : String(error))
    }
}
