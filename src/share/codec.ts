import { CHROMATIC_ABERRATION_ID, CHROMATIC_ABERRATION_VERSION, canonicalChromaticAberration } from '../export/effects'
import { openingZoom } from '../export/openingZoom'
import { EXPORT_SCALES, type SceneRecipeV2 } from '../export/types'
import { ditherModeOf, lightsOf, withLights } from '../export/sceneLook'
import {
    DEFAULT_DITHER, DEFAULT_FOCUS, DEFAULT_KNOBS, DEFAULT_LOOK, DITHER_MODES, KNOB_LIMITS, LIGHT_LIMITS, MAX_LIGHTS, SCENE_RANGES, TILT_LIMITS,
    type DitherMode, type PlanetKnobs, type PlanetLook,
} from '../tsl/settings'
import type { PlanetTypeId } from '../tsl/values'
import { DEFAULT_PULSAR, NUMBER_KNOBS, RANGES, STYLE_IDS, UNITS, type PulsarKnobs } from '../tsl/pulsar/spec'
import { FACTS, SHARE_TYPES } from './planets'
import { createReader, createWriter, type Stream } from './stream'

interface World {
    recipe: SceneRecipeV2
    speed: number
    aberration: boolean
}

/* The live view: canvas, center, and export settings don't travel, and the aberration toggle overrides the recipe's effects. */
export interface LiveWorld extends World { framed: false }

/* The composer: dither, aberration, and phase are the recipe's, and no aberration effect means none. livePhase is where the live view stands at speed 0. */
export interface FramedWorld extends World { framed: true, livePhase: number, liveDither: DitherMode }

export type SharedWorld = LiveWorld | FramedWorld

export class ShareLinkError extends Error {
    constructor(readonly detail: string) {
        super("That link is incomplete or damaged, so its planet can't be rebuilt.")
        this.name = 'ShareLinkError'
    }
}

const VERSION = FACTS.length - 1
const BASES = ['transparent', 'solid', 'gradient'] as const
const DIRECTIONS = ['forward', 'reverse', 'ping-pong'] as const
const PIXEL_PRESETS = [32, 64, 128, 256, 512, 1024, 2048]
const WHITE = 0xffffff
const INLINE_SEED = 0xfffff
const MORE_TYPES = 15
// Mirrors MAX_EXPORT_PIXELS in recipe.ts
const MAX_CANVAS_PIXELS = 268_435_456
const RANDOM_PRESSES = 64

interface FlatLight { x: number, y: number, color: number, intensity: number, focus: number, on: boolean }
interface FlatStars { seed: number, density: number, brightness: number, size: number, special: number }
interface FlatFrame {
    width: number, height: number, x: number, y: number, zoom: number, animationZoom: number, count: number, columns: number, margin: number
    start: number, end: number, direction: number, fps: number, live: number
    dither: number, aberration: boolean
}

// Whole steps of each control, with every setting the type ignores at its default
interface Flat {
    version: number
    type: PlanetTypeId
    seed: number
    pixels: number
    tilt: number
    // Twentieths
    speed: number
    // Ten-thousandths, as are positions and the backdrop's decimals
    phase: number
    scale: number
    detail: number
    // Hundredths, or -1 to follow the seed
    cover: number
    ringRoll: number
    ringPitch: number
    roll: number
    pitch: number
    yaw: number
    // The pulsar's style index, then each of NUMBER_KNOBS in link steps
    pulsar: readonly number[]
    // One bit per layer
    hidden: number
    colors: readonly number[]
    // Null on self-lit types
    lights: readonly FlatLight[] | null
    // The live view's look; the frame holds the export's
    dither: number
    aberration: boolean
    drama: number
    tint: number
    highlight: number
    backdrop: { base: number, color: number, gradient: number, stars: FlatStars | null }
    frame: FlatFrame | null
}

const ANGLES = ['ringRoll', 'ringPitch', 'roll', 'pitch', 'yaw'] as const

// Checked before rounding, which would pull a value just outside back in.
const steps = (value: number, perUnit: number, [min, max]: readonly [number, number]): number => {
    if (!(value >= min && value <= max)) throw new RangeError(`${value} is outside ${min} to ${max}`)
    return Math.round(value * perUnit) + 0
}
const tenThousandths = (value: number, range: readonly [number, number] = SCENE_RANGES.decimal): number => steps(value, 1e4, range)
const degrees = (knobs: PlanetKnobs, key: typeof ANGLES[number]): number => steps(knobs[key], 1, KNOB_LIMITS[key])
const flatLook = ({ drama, tintStrength, highlight }: PlanetLook): Pick<Flat, 'drama' | 'tint' | 'highlight'> =>
    ({ drama: steps(drama, 100, [0, 1]), tint: steps(tintStrength, 100, [0, 1]), highlight: steps(highlight, 100, [0, 1]) })

const flatPulsar = (knobs: PulsarKnobs): number[] => [
    STYLE_IDS.indexOf(knobs.style), ...NUMBER_KNOBS.map((key) => steps(knobs[key], UNITS[key], RANGES[key].slice(0, 2) as [number, number])),
]
const DEFAULT_PULSAR_FLAT = flatPulsar(DEFAULT_PULSAR)
const pulsarOf = (flat: readonly number[]): PulsarKnobs => ({
    style: STYLE_IDS[flat[0]!]!,
    ...Object.fromEntries(NUMBER_KNOBS.map((key, index) => [key, flat[index + 1]! / UNITS[key] + 0])) as Omit<PulsarKnobs, 'style'>,
})

// The knobs as a link reads them back, so the automatic zoom is worked out on the same values both ways
const linkedKnobs = (knobs: PlanetKnobs | undefined): PlanetKnobs | undefined =>
    knobs?.pulsar ? { ...knobs, pulsar: pulsarOf(flatPulsar(knobs.pulsar)) } : knobs

const DEFAULT_FRAME: FlatFrame = {
    width: 1920, height: 1080, x: 5000, y: 5000, zoom: 0, animationZoom: 0, count: 60, columns: 8, margin: 0,
    start: 0, end: 10_000, direction: 0, fps: 12, live: 0, dither: 0, aberration: false,
}

const factsFor = (version: number): typeof FACTS[number] => {
    const facts = FACTS[version]
    if (!facts) throw new RangeError('unknown version')
    return facts
}

const defaultsFor = (version: number, type: PlanetTypeId, seed: number): Flat => {
    const { standingLight, defaultColors } = factsFor(version)
    const standing = standingLight(type)
    return {
        version, type, seed, pixels: 100, tilt: 0, speed: -2, phase: 0,
        ...DEFAULT_KNOBS, scale: steps(DEFAULT_KNOBS.scale, 100, KNOB_LIMITS.scale), cover: -1, pulsar: DEFAULT_PULSAR_FLAT, hidden: 0,
        colors: defaultColors(type, seed),
        lights: standing && [{ x: standing[0], y: standing[1], color: WHITE, intensity: 100, focus: DEFAULT_FOCUS, on: true }],
        dither: DITHER_MODES.indexOf(DEFAULT_DITHER), aberration: true, ...flatLook(DEFAULT_LOOK),
        backdrop: { base: 0, color: 0, gradient: 0, stars: { seed, density: 10_000, brightness: 10_000, size: 10_000, special: 5000 } },
        frame: null,
    }
}

type NumberKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T]

// One bit when the value is the default
const optional = <T extends Record<K, number>, K extends NumberKey<T>>(
    io: Stream, target: T, base: T, key: K, min: number, max: number,
): void => {
    if (io.flag(target[key] !== base[key])) (target as Record<K, number>)[key] = io.range(target[key], min, max)
}

/* Types past the first 15 take 8 more bits. */
export const typeField = (io: Stream, code: number): number => {
    const low = io.range(Math.min(code, MORE_TYPES), 0, MORE_TYPES)
    return low < MORE_TYPES ? low : io.range(code, MORE_TYPES, MORE_TYPES + 255)
}

const seedField = (io: Stream, seed: number): number => {
    const low = io.range(Math.min(seed, INLINE_SEED), 0, INLINE_SEED)
    return low < INLINE_SEED ? low : io.range(seed, INLINE_SEED, Number.MAX_SAFE_INTEGER)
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
const paletteSpelling = ({ version, type, seed, colors }: Flat, defaults: readonly number[]): { kind: number, press: number } => {
    const editBits = (from: readonly number[]): number => {
        const edits = colors.filter((color, index) => color !== from[index]).length
        return edits === 0 ? 0 : colors.length + 24 * edits
    }
    let best = { kind: PALETTE_EDITS, press: 1 }
    let bestBits = editBits(defaults)
    const offer = (kind: number, press: number, bits: number): void => {
        if (bits < bestBits) [best, bestBits] = [{ kind, press }, bits]
    }
    factsFor(version).randomPalettes(type, seed, RANDOM_PRESSES).forEach((palette, index) => { offer(PALETTE_RANDOM, index + 1, 7 + editBits(palette)) })
    offer(PALETTE_FULL, 1, 24 * colors.length)
    return best
}

const passPalette = (io: Stream, flat: Flat, base: Flat): void => {
    const { colors } = flat
    const spelling = io.reading ? { kind: 0, press: 1 } : paletteSpelling(flat, base.colors)
    const kind = io.range(spelling.kind, PALETTE_EDITS, PALETTE_FULL)
    const color = (index: number): number => io.range(colors[index]!, 0, WHITE)
    if (kind === PALETTE_FULL) {
        flat.colors = colors.map((_, index) => color(index))
        return
    }
    const from = kind === PALETTE_EDITS ? base.colors
        : factsFor(flat.version).randomPalettes(flat.type, flat.seed, io.range(spelling.press, 1, RANDOM_PRESSES)).at(-1)!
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

const passBackdrop = (io: Stream, flat: Flat, base: Flat): void => {
    const backdrop = { ...flat.backdrop }
    backdrop.base = io.range(backdrop.base, 0, BASES.length - 1)
    if (BASES[backdrop.base] === 'solid') backdrop.color = io.range(backdrop.color, 0, WHITE)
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
    const frame = { ...flat.frame ?? DEFAULT_FRAME }
    frame.width = io.range(frame.width, 1, 32_768)
    frame.height = io.range(frame.height, 1, 32_768)
    if (frame.width * frame.height > MAX_CANVAS_PIXELS) throw new RangeError('canvas too large')
    optionalDecimal(io, frame, DEFAULT_FRAME, 'x')
    optionalDecimal(io, frame, DEFAULT_FRAME, 'y')
    // zoom 0 means automatic; a picked zoom is its place in EXPORT_SCALES plus 1.
    optional(io, frame, DEFAULT_FRAME, 'zoom', 0, EXPORT_SCALES.length)
    optional(io, frame, DEFAULT_FRAME, 'animationZoom', 0, EXPORT_SCALES.length - 1)
    optional(io, frame, DEFAULT_FRAME, 'count', 1, 4096)
    optional(io, frame, DEFAULT_FRAME, 'columns', 1, 4096)
    optional(io, frame, DEFAULT_FRAME, 'margin', 0, 4096)
    optionalDecimal(io, frame, DEFAULT_FRAME, 'start')
    optionalDecimal(io, frame, DEFAULT_FRAME, 'end')
    optional(io, frame, DEFAULT_FRAME, 'direction', 0, DIRECTIONS.length - 1)
    optional(io, frame, DEFAULT_FRAME, 'fps', 1, 100)
    optionalDecimal(io, frame, DEFAULT_FRAME, 'live')
    // Relative to the live look, whose group passes first
    frame.dither = io.flag(frame.dither !== flat.dither) ? io.range(frame.dither, 0, DITHER_MODES.length - 1) : flat.dither
    frame.aberration = io.flag(frame.aberration !== flat.aberration) !== flat.aberration
    flat.frame = frame
}

const passPulsar = (io: Stream, flat: Flat, base: Flat): void => {
    const pulsar = [...flat.pulsar]
    const limits = [[0, STYLE_IDS.length - 1], ...NUMBER_KNOBS.map((key) => [RANGES[key][0] * UNITS[key], RANGES[key][1] * UNITS[key]].map(Math.round))]
    limits.forEach(([low, high], index) => {
        if (io.flag(pulsar[index] !== base.pulsar[index])) pulsar[index] = io.range(pulsar[index]!, low!, high!)
    })
    flat.pulsar = pulsar
}

interface Group {
    keys: readonly (keyof Flat)[]
    pass: (io: Stream, flat: Flat, base: Flat) => void
}

// Append only: old links then stay readable. A new field inside a group here needs a new VERSION.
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
    { keys: ['hidden'], pass: (io, flat) => { flat.hidden = io.range(flat.hidden, 0, 2 ** factsFor(flat.version).layerNames(flat.type).length - 1) } },
    { keys: ['frame'], pass: passFrame },
    { keys: ['pulsar'], pass: passPulsar },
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

const flattenLights = (recipe: SceneRecipeV2): FlatLight[] | null =>
    lightsOf(recipe)?.map(({ position, color, intensity, focus, on }) => ({
        x: tenThousandths(position[0], SCENE_RANGES.lightPosition), y: tenThousandths(position[1], SCENE_RANGES.lightPosition), color: packColor(color),
        intensity: steps(intensity, 100, LIGHT_LIMITS.intensity), focus: steps(focus, 1, LIGHT_LIMITS.focus), on,
    })) ?? null

const flatten = (world: SharedWorld, version: number): Flat => {
    const { recipe, speed, framed } = world
    const { layerNames, abilitiesOf, seededCover } = factsFor(version)
    const { celestialType: type, seed, body, knobs, look, backdrop, canvas, effects } = recipe
    const base = defaultsFor(version, type, seed)
    const aberration = canonicalChromaticAberration(effects)
    if (effects.length > (aberration ? 1 : 0)) throw new RangeError('unknown effect')
    const { solid, ring, scale, detail } = abilitiesOf(type)
    const coverless = seededCover(type, seed) === null
    const colors = recipe.palette.flat()
    const { stars } = backdrop
    const twentieths = steps(speed, 20, [-2, 2])
    const zoom = EXPORT_SCALES.indexOf(recipe.export.scale)
    if (framed && zoom < 0) throw new RangeError(`${recipe.export.scale} is not an export zoom`)
    return {
        ...base,
        pixels: recipe.pixels,
        tilt: steps(body.rotation, 1, TILT_LIMITS),
        speed: twentieths,
        // A spinning planet has no phase to keep, so when it was shared never changes its link.
        phase: framed || twentieths === 0 ? tenThousandths(body.phase) : 0,
        ...(knobs && {
            ...(scale && { scale: steps(knobs.scale, 100, KNOB_LIMITS.scale) }),
            ...(detail && { detail: knobs.detail }),
            // Kept even at the seed's shown cover, which draws the same but rerolls differently.
            cover: knobs.cover === null || coverless ? -1 : steps(knobs.cover, 100, KNOB_LIMITS.cover),
            ...(ring && { ringRoll: degrees(knobs, 'ringRoll'), ringPitch: degrees(knobs, 'ringPitch') }),
            ...(solid && { roll: degrees(knobs, 'roll'), pitch: degrees(knobs, 'pitch'), yaw: degrees(knobs, 'yaw') }),
            ...(type === 'pulsar' && knobs.pulsar && { pulsar: flatPulsar(knobs.pulsar) }),
        }),
        hidden: layerNames(type).reduce((mask, name, index) =>
            recipe.layers.some(({ id, visible }) => id === name && !visible) ? mask | 1 << index : mask, 0),
        // A missing slot is black, as setColors in paletteSystem.ts reads it.
        colors: base.colors.map((_, index) => packColor(colors[index] ?? '#000000')),
        lights: base.lights && (flattenLights(recipe) ?? base.lights),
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
        frame: framed ? {
            width: canvas.width, height: canvas.height, x: tenThousandths(body.center[0]), y: tenThousandths(body.center[1]),
            zoom: recipe.export.zoomPicked || recipe.export.scale !== openingZoom(type, recipe.pixels, canvas, linkedKnobs(knobs)) ? zoom + 1 : 0,
            animationZoom: EXPORT_SCALES.indexOf(recipe.export.animationScale ?? 1), count: recipe.export.frameCount, columns: recipe.export.columns,
            margin: recipe.export.margin, start: tenThousandths(recipe.export.startPhase), end: tenThousandths(recipe.export.endPhase),
            direction: DIRECTIONS.indexOf(recipe.export.direction), fps: steps(recipe.export.framesPerSecond, 1, [1, 100]),
            live: twentieths === 0 ? tenThousandths(world.livePhase) : 0,
            dither: DITHER_MODES.indexOf(ditherModeOf(recipe)), aberration: aberration?.enabled ?? false,
        } : null,
    }
}

const unflatten = (flat: Flat): SharedWorld => {
    const base = defaultsFor(flat.version, flat.type, flat.seed)
    const differs = (...keys: (keyof Flat)[]): boolean => keys.some((key) => JSON.stringify(flat[key]) !== JSON.stringify(base[key]))
    const { stars, ...backdrop } = flat.backdrop
    const frame = flat.frame ?? DEFAULT_FRAME
    const liveDither = DITHER_MODES[flat.dither]!
    const ditherMode = flat.frame ? DITHER_MODES[flat.frame.dither]! : liveDither
    const lights = flat.lights?.map(({ x, y, color, intensity, focus, on }) =>
        ({ position: [x / 1e4, y / 1e4] as const, color: hexColor(color), intensity: intensity / 100, focus, on })) ?? null
    const kind = BASES[backdrop.base]!
    const knobs: PlanetKnobs | undefined = differs('scale', 'detail', 'cover', 'ringRoll', 'ringPitch', 'roll', 'pitch', 'yaw', 'pulsar') ? {
        scale: flat.scale / 100, detail: flat.detail, cover: flat.cover < 0 ? null : flat.cover / 100,
        ringRoll: flat.ringRoll, ringPitch: flat.ringPitch, roll: flat.roll, pitch: flat.pitch, yaw: flat.yaw,
        ...(differs('pulsar') && { pulsar: pulsarOf(flat.pulsar) }),
    } : undefined
    return {
        speed: flat.speed / 20,
        aberration: flat.aberration,
        ...(flat.frame ? { framed: true, livePhase: flat.frame.live / 1e4, liveDither } : { framed: false }),
        recipe: {
            schema: 'pixelplanetsplus-scene@2',
            celestialType: flat.type,
            canvas: { width: frame.width, height: frame.height },
            body: withLights({ center: [frame.x / 1e4, frame.y / 1e4], phase: flat.phase / 1e4, rotation: flat.tilt, light: null }, lights),
            seed: flat.seed,
            pixels: flat.pixels,
            palette: [flat.colors.map(hexColor)],
            layers: factsFor(flat.version).layerNames(flat.type).map((id, index) => ({ id, visible: (flat.hidden & 1 << index) === 0 })),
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
                scale: frame.zoom ? EXPORT_SCALES[frame.zoom - 1]! : openingZoom(flat.type, flat.pixels, { width: frame.width, height: frame.height }, knobs),
                ...(frame.zoom !== 0 && { zoomPicked: true as const }),
                ...(frame.animationZoom !== 0 && { animationScale: EXPORT_SCALES[frame.animationZoom]! }), frameCount: frame.count, columns: frame.columns, margin: frame.margin,
                startPhase: frame.start / 1e4, endPhase: frame.end / 1e4, direction: DIRECTIONS[frame.direction]!, framesPerSecond: frame.fps,
            },
            effects: [{ id: CHROMATIC_ABERRATION_ID, version: CHROMATIC_ABERRATION_VERSION, enabled: flat.frame?.aberration ?? flat.aberration, parameters: {} }],
        },
    }
}

const encode = (world: SharedWorld, version: number): string => {
    const flat = flatten(world, version)
    const writer = createWriter()
    writer.range(version, 0, 7)
    typeField(writer, SHARE_TYPES.findIndex((type) => type === flat.type))
    seedField(writer, flat.seed)
    passGroups(writer, flat, defaultsFor(version, flat.type, flat.seed))
    return writer.finish()
}

/* Values snap to their control's step. Throws a RangeError for one outside its control's range. */
export const encodeShare = (world: SharedWorld): string => encode(world, VERSION)

export const defaultWorld = (type: PlanetTypeId, seed: number): SharedWorld => unflatten(defaultsFor(VERSION, type, seed))

/* Throws a ShareLinkError for anything encodeShare would not have written. */
export const decodeShare = (payload: string): SharedWorld => {
    try {
        const reader = createReader(payload)
        const version = reader.range(0, 0, 7)
        const type = SHARE_TYPES[typeField(reader, 0)]
        if (!type) throw new RangeError('unknown type')
        const flat = defaultsFor(version, type, seedField(reader, 0))
        passGroups(reader, flat, defaultsFor(version, type, flat.seed))
        reader.finish()
        const world = unflatten(flat)
        if (encode(world, version) !== payload) throw new RangeError('not in its shortest form')
        return world
    } catch (error) {
        throw new ShareLinkError(error instanceof Error ? error.message : String(error))
    }
}
