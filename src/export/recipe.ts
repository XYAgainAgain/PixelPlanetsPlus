import { canHaveAtmosphere, defaultAtmosphere } from '../tsl/atmosphereSpec'
import { ASH_LIMITS, ashName, ashOverrides, seededAsh } from '../tsl/ashSpec'
import {
    DEFAULT_FALLOFF, DITHER_MODES, KNOB_LIMITS, LIGHT_LIMITS, MAX_LIGHTS, MAX_RINGS, RING_LIMITS, SCENE_RANGES, TILT_LIMITS, hundredths, tipLimits, isDefaultKnobs, isDefaultLook, isStarType,
    wholeDegrees, type LightSource, type PlanetKnobs, type PlanetLook, type StarTypeId,
} from '../tsl/settings'
import { EVERYONE, CURVED_KEYS, RING_UNITS, STYLE_IDS as RING_STYLES, isDisk, type RingSpec, type StyleId as RingStyle, type Swatches } from '../tsl/ring/spec'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../tsl/values'
import { holeCode } from '../tsl/blackHole/code'
import type { HoleKnobs } from '../tsl/blackHole/choice'
import { BEAM_IDS, DEFAULT_PULSAR, NUMBER_KNOBS, RANGES, STYLE_IDS, UNITS, samePulsar, type BeamId, type PulsarKnobs, type StyleId } from '../tsl/pulsar/spec'
import { CAP_KINDS, GROUND_LOOKS, GROWTHS, MOST_KINDS, SIZE_LIMITS, THICKNESS_LIMITS, floraKnob, floraOf } from '../tsl/planets/fungalSpec'
import { DEFAULT_GAS, GAS_KEYS, GAS_RANGES, GAS_UNITS, isPoleSides, sameGas, type GasKnobs } from '../tsl/planets/gasGiantSpec'
import { BUDDY_IDS, NO_BUDDY, sameBuddy, type BuddyKnobs } from '../tsl/star/buddy'
import { CHOICE_KEYS, choiceKnob, modelOf, type AnyChoice } from '../tsl/star/family'
import { DISK_KNOBS, DISK_LOOK_IDS } from '../tsl/disk/spec'
import { systemCode } from '../tsl/group/systems'
import type { System } from '../tsl/group/system'
import { DIGIT_POWERS, fiveDigits, type ChoiceFields, type Range } from '../share/fields'
import { withDither, withLights } from './sceneLook'
import { EXPORT_SCALES } from './types'
import type { BackdropBaseV2, BackdropStarsV2, BackdropV2, ExportEffectV1, ExportScale, PlaybackDirection, SceneRecipeV3, Vec2 } from './types'

export const SCENE_SCHEMA = 'pixelplanetsplus-scene@3' as const
export const MAX_EXPORT_DIMENSION = 32_768
export const MAX_EXPORT_PIXELS = 268_435_456
// Matches the controls' range
export const MIN_FRAMES_PER_SECOND = 1
export const MAX_FRAMES_PER_SECOND = 100
// Well above anything the app writes
export const SCENE_LIMITS = {
    paletteGroups: 8,
    paletteColors: 64,
    layers: 32,
    effects: 16,
    effectParameters: 32,
    textBytes: 128,
    frameCount: 4096,
    columns: 4096,
    margin: 4096,
} as const

export class SceneRecipeError extends Error {
    constructor(message: string, readonly path = '') {
        super(path ? `${path}: ${message}` : message)
        this.name = 'SceneRecipeError'
    }
}

const object = (value: unknown, path: string): Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new SceneRecipeError('expected an object', path)
    }
    return value as Record<string, unknown>
}

const text = (value: unknown, path: string): string => {
    if (typeof value !== 'string') throw new SceneRecipeError('expected a string', path)
    if (new TextEncoder().encode(value).length > SCENE_LIMITS.textBytes) {
        throw new SceneRecipeError(`expected at most ${SCENE_LIMITS.textBytes} bytes`, path)
    }
    return value
}

const list = (value: unknown, path: string, maximum: number): unknown[] => {
    if (!Array.isArray(value)) throw new SceneRecipeError('expected an array', path)
    if (value.length > maximum) throw new SceneRecipeError(`expected at most ${maximum} entries`, path)
    return value
}

const finite = (value: unknown, path: string): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new SceneRecipeError('expected a finite number', path)
    return value
}

const integer = (value: unknown, path: string, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): number => {
    const result = finite(value, path)
    if (!Number.isSafeInteger(result) || result < minimum || result > maximum) {
        throw new SceneRecipeError(`expected an integer from ${minimum} to ${maximum}`, path)
    }
    return result
}

const inRange = (value: number, [minimum, maximum]: readonly [number, number], path: string): number => {
    if (value < minimum || value > maximum) throw new SceneRecipeError(`expected ${minimum} to ${maximum}`, path)
    return value
}

// Links carry 4 decimals, so a link draws the same picture
const decimal = (value: unknown, path: string, range: readonly [number, number] = SCENE_RANGES.decimal): number =>
    inRange(Math.round(finite(value, path) * 1e4) / 1e4 + 0, range, path)

const boolean = (value: unknown, path: string): boolean => {
    if (typeof value !== 'boolean') throw new SceneRecipeError('expected a boolean', path)
    return value
}

const tuple = (value: unknown, path: string, range?: readonly [number, number]): Vec2 => {
    if (!Array.isArray(value) || value.length !== 2) throw new SceneRecipeError('expected a two-number tuple', path)
    return [decimal(value[0], `${path}[0]`, range), decimal(value[1], `${path}[1]`, range)]
}

const oneOf = <T extends string>(value: unknown, choices: readonly T[], path: string): T => {
    if (typeof value !== 'string' || !choices.includes(value as T)) {
        throw new SceneRecipeError(`expected one of ${choices.join(', ')}`, path)
    }
    return value as T
}

const hexColor = (value: unknown, path: string): string => {
    const color = text(value, path)
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new SceneRecipeError('expected a six-digit hex color', path)
    return color.toLowerCase()
}

const validateStars = (value: unknown, path: string): BackdropStarsV2 => {
    const source = object(value, path)
    return {
        seed: integer(source.seed, `${path}.seed`, 0),
        density: decimal(source.density, `${path}.density`, SCENE_RANGES.density),
        brightness: decimal(source.brightness, `${path}.brightness`, SCENE_RANGES.brightness),
        starScale: decimal(source.starScale, `${path}.starScale`, SCENE_RANGES.starScale),
        specialStarMix: decimal(source.specialStarMix, `${path}.specialStarMix`, SCENE_RANGES.specialStarMix),
    }
}

const validateBackdrop = (value: unknown): BackdropV2 => {
    const source = object(value, 'backdrop')
    const baseSource = object(source.base, 'backdrop.base')
    const kind = oneOf(baseSource.kind, ['transparent', 'solid', 'gradient'] as const, 'backdrop.base.kind')
    const base: BackdropBaseV2 = kind === 'transparent' ? { kind }
        : kind === 'solid' ? { kind, color: hexColor(baseSource.color, 'backdrop.base.color') }
            : { kind, phase: decimal(baseSource.phase, 'backdrop.base.phase', SCENE_RANGES.gradientPhase) }
    return { base, stars: source.stars === null ? null : validateStars(source.stars, 'backdrop.stars') }
}

const validateEffects = (value: unknown): ExportEffectV1[] => {
    return list(value, 'effects', SCENE_LIMITS.effects).map((entry, index) => {
        const path = `effects[${index}]`
        const source = object(entry, path)
        const rawParameters = object(source.parameters, `${path}.parameters`)
        if (Object.keys(rawParameters).length > SCENE_LIMITS.effectParameters) {
            throw new SceneRecipeError(`expected at most ${SCENE_LIMITS.effectParameters} parameters`, `${path}.parameters`)
        }
        const parameters: Record<string, boolean | number | string> = {}
        for (const [key, parameter] of Object.entries(rawParameters)) {
            text(key, `${path}.parameters`)
            if (typeof parameter === 'string') text(parameter, `${path}.parameters.${key}`)
            if (typeof parameter !== 'boolean' && typeof parameter !== 'string'
                && (typeof parameter !== 'number' || !Number.isFinite(parameter))) {
                throw new SceneRecipeError('expected a boolean, finite number, or string', `${path}.parameters.${key}`)
            }
            parameters[key] = parameter
        }
        return {
            id: text(source.id, `${path}.id`),
            version: integer(source.version, `${path}.version`, 1),
            enabled: boolean(source.enabled, `${path}.enabled`),
            parameters,
        }
    })
}

const validatePulsar = (value: unknown): PulsarKnobs | undefined => {
    if (value === undefined) return undefined
    const source = object(value, 'knobs.pulsar')
    if (!STYLE_IDS.includes(source.style as StyleId)) throw new SceneRecipeError(`expected one of ${STYLE_IDS.join(', ')}`, 'knobs.pulsar.style')
    if (!BEAM_IDS.includes(source.beams as BeamId)) throw new SceneRecipeError(`expected one of ${BEAM_IDS.join(', ')}`, 'knobs.pulsar.beams')
    const numbers = Object.fromEntries(NUMBER_KNOBS.map((key) => {
        const path = `knobs.pulsar.${key}`
        const [low, high] = RANGES[key]
        return [key, Math.round(inRange(finite(source[key], path), [low, high], path) * UNITS[key]) / UNITS[key] + 0]
    }))
    const pulsar = { style: source.style as StyleId, beams: source.beams as BeamId, ...numbers } as PulsarKnobs
    return samePulsar(pulsar, DEFAULT_PULSAR) ? undefined : pulsar
}

const validateGas = (value: unknown): GasKnobs | undefined => {
    if (value === undefined) return undefined
    const source = object(value, 'knobs.gas')
    const gas = Object.fromEntries(GAS_KEYS.map((key) => {
        const path = `knobs.gas.${key}`
        const [low, high] = GAS_RANGES[key]
        return [key, Math.round(inRange(finite(source[key], path), [low, high], path) * GAS_UNITS[key]) / GAS_UNITS[key] + 0]
    })) as unknown as GasKnobs
    if (!isPoleSides(gas.poleSides)) throw new SceneRecipeError('expected 0 or 3 to 8 sides', 'knobs.gas.poleSides')
    return sameGas(gas, DEFAULT_GAS) ? undefined : gas
}

const DIGIT_RANGE = [10 ** DIGIT_POWERS[0], 9.9999 * 10 ** DIGIT_POWERS[1]] as const
const stepped = (value: unknown, path: string, [low, high, step]: Range): number => {
    const units = Math.round(1 / step)
    return Math.round(inRange(finite(value, path), [low, high], path) * units) / units + 0
}
const recipeFields = (at: string): ChoiceFields => {
    const some = (key: string, value: unknown, ids: readonly string[], read: (id: string, value: unknown, path: string) => unknown): never => {
        const source = object(value, `${at}.${key}`)
        return Object.fromEntries(ids.filter((id) => source[id] !== undefined).map((id) => [id, read(id, source[id], `${at}.${key}.${id}`)])) as never
    }
    return {
        reading: false,
        changed: () => true,
        at: (key, value) => {
            object(value, `${at}.${key}`)
            return recipeFields(`${at}.${key}`)
        },
        step: (key, value, range) => stepped(value, `${at}.${key}`, range),
        seed: (key, value) => integer(value, `${at}.${key}`),
        fiveDigits: (key, value) => fiveDigits(inRange(finite(value, `${at}.${key}`), DIGIT_RANGE, `${at}.${key}`)),
        colors: (key, values, standing) => {
            if (values === undefined) return undefined
            const colors = list(values, `${at}.${key}`, standing.length).map((color, index) => hexColor(color, `${at}.${key}[${index}]`))
            if (colors.length !== standing.length) throw new SceneRecipeError(`expected ${standing.length} colors`, `${at}.${key}`)
            return colors.join() === standing.join() ? undefined : colors
        },
        flag: (key, value) => boolean(value, `${at}.${key}`),
        one: (key, value, ids) => oneOf(value, ids, `${at}.${key}`),
        pick: (key, value, ids, _, none) => value === none ? none : oneOf(value, ids, `${at}.${key}`),
        number: (key, value, range, none) => value === none ? none : stepped(value, `${at}.${key}`, range),
        held: (key, values, ids, knobs) => some(key, values, ids, (id, value, path) => stepped(value, path, knobs[id as typeof ids[number]].range)),
        picks: (key, values, ids) => some(key, values, Object.keys(ids), (id, value, path) => oneOf(value, ids[id]!, path)),
    }
}
const validateStar = (knobs: Record<string, unknown>, type: PlanetTypeId, seed: number): Partial<PlanetKnobs> | null => {
    if (!isStarType(type) || knobs[CHOICE_KEYS[type]] === undefined) return null
    const at = `knobs.${CHOICE_KEYS[type]}`
    return choiceKnob(type, modelOf(type).fields(recipeFields(at), seed, object(knobs[CHOICE_KEYS[type]], at) as unknown as AnyChoice))
}

const validateHole = (value: unknown, seed: number): HoleKnobs | undefined => {
    const { holeFields, holeKnob, seededHole } = holeCode()
    return holeKnob(seed, holeFields(recipeFields('knobs.hole'), seededHole(seed).hole, object(value, 'knobs.hole') as unknown as HoleKnobs))
}

const validateGroup = (value: unknown, type: StarTypeId, seed: number): System => {
    const at = 'knobs.group'
    try {
        return systemCode().systemFields(recipeFields(at), type, seed, systemCode().wellFormed(object(value, at)))
    } catch (error) {
        throw error instanceof RangeError ? new SceneRecipeError(error.message, at) : error
    }
}

const validateBuddy = (value: unknown): BuddyKnobs | undefined => {
    const source = object(value, 'knobs.buddy')
    const buddy = {
        on: boolean(source.on, 'knobs.buddy.on'), pick: source.pick === null ? null : oneOf(source.pick, BUDDY_IDS, 'knobs.buddy.pick'),
        exported: boolean(source.exported, 'knobs.buddy.exported'),
    }
    return sameBuddy(buddy, NO_BUDDY) ? undefined : buddy
}

/* `places` are the hosts in a group */
const validateRing = (value: unknown, path: string, places: readonly string[] | null = null): RingSpec => {
    const source = object(value, path)
    if (!RING_STYLES.includes(source.style as RingStyle)) throw new SceneRecipeError(`expected one of ${RING_STYLES.join(', ')}`, `${path}.style`)
    const curved = Object.fromEntries(CURVED_KEYS.map((key) => {
        const at = `${path}.${key}`
        return [key, Math.round(inRange(finite(source[key], at), RING_LIMITS[key], at) * RING_UNITS) / RING_UNITS + 0]
    }))
    const degrees = (key: 'roll' | 'pitch'): number => inRange(wholeDegrees(finite(source[key], `${path}.${key}`)), RING_LIMITS[key], `${path}.${key}`)
    const colors = list(source.colors, `${path}.colors`, 6).map((color, index) => hexColor(color, `${path}.colors[${index}]`))
    if (colors.length !== 6) throw new SceneRecipeError('expected 6 colors', `${path}.colors`)
    const disk = source.style === 'disk' ? object(source.disk, `${path}.disk`) : null
    const detail = (key: 'arms' | 'gaps' | 'planets'): number => stepped(disk![key], `${path}.disk.${key}`, DISK_KNOBS[key].range)
    return {
        style: source.style as RingStyle,
        on: boolean(source.on, `${path}.on`), shadow: boolean(source.shadow, `${path}.shadow`), equatorial: boolean(source.equatorial, `${path}.equatorial`),
        ...curved as Record<typeof CURVED_KEYS[number], number>,
        shape: Math.round(inRange(finite(source.shape, `${path}.shape`), RING_LIMITS.shape, `${path}.shape`) * RING_UNITS) / RING_UNITS + 0,
        roll: degrees('roll') % 360, pitch: degrees('pitch'),
        seed: integer(source.seed, `${path}.seed`, ...RING_LIMITS.seed),
        colors: colors as unknown as Swatches,
        ...(places && { circles: oneOf(source.circles ?? places[0], places, `${path}.circles`) }),
        ...(places && source.shift !== undefined && { shift: Math.round(inRange(finite(source.shift, `${path}.shift`), [0, 20], `${path}.shift`) * 1e4) % 200_000 / 1e4 }),
        ...(disk && { disk: { look: oneOf(disk.look, DISK_LOOK_IDS, `${path}.disk.look`), arms: detail('arms'), gaps: detail('gaps'), planets: detail('planets') } }),
    }
}

/* Drops settings the type doesn't use, as its links do. */
const validateKnobs = (value: unknown, type: PlanetTypeId, seed: number): PlanetKnobs | undefined => {
    if (value === undefined) return undefined
    const source = object(value, 'knobs')
    const degrees = (key: 'ringRoll' | 'ringPitch' | 'tip' | 'pivot', limits: readonly [number, number] = KNOB_LIMITS[key]): number =>
        inRange(wholeDegrees(finite(source[key], `knobs.${key}`)), limits, `knobs.${key}`)
    if (isStarType(type) && source.group !== undefined) {
        const group = validateGroup(source.group, type, seed)
        const worn = source.rings === undefined ? [] : list(source.rings, 'knobs.rings', MAX_RINGS)
            .map((ring, index) => validateRing(ring, `knobs.rings[${index}]`, [...group.bodies.map(({ id }) => id), EVERYONE]))
        const kept = systemCode().groupKnobs(group, worn, { tip: degrees('tip', tipLimits(type)), pivot: degrees('pivot') })
        if ((kept.rings?.length ?? 0) < worn.length) throw new SceneRecipeError('expected at most 1 Disk on each star', 'knobs.rings')
        return kept
    }
    const pulsar = type === 'pulsar' ? validatePulsar(source.pulsar) : undefined
    const rings = (PLANETS[type] as PlanetValues).ringHost === true && source.rings !== undefined
        ? list(source.rings, 'knobs.rings', MAX_RINGS).map((ring, index) => validateRing(ring, `knobs.rings[${index}]`)) : []
    if (rings.filter(isDisk).length > 1) throw new SceneRecipeError('expected at most 1 Disk', 'knobs.rings')
    if (type === 'blackHole' && rings.some(isDisk)) throw new SceneRecipeError('expected no Disk around a black hole', 'knobs.rings')
    const gas = type === 'gasGiant1' ? validateGas(source.gas) : undefined
    const star = validateStar(source, type, seed)
    const buddy = isStarType(type) && source.buddy !== undefined ? validateBuddy(source.buddy) : undefined
    const ash = ashName(type) && source.ash !== undefined ? (() => {
        const { on, amount, count, height, hidden } = object(source.ash, 'knobs.ash')
        const decimalKnob = (value: unknown, key: 'amount' | 'height'): number =>
            hundredths(inRange(finite(value, `knobs.ash.${key}`), ASH_LIMITS[key], `knobs.ash.${key}`))
        return ashOverrides({
            ...(on !== undefined && { on: boolean(on, 'knobs.ash.on') }),
            ...(amount !== undefined && { amount: decimalKnob(amount, 'amount') }),
            ...(count !== undefined && { count: integer(count, 'knobs.ash.count', ...ASH_LIMITS.count) }),
            ...(height !== undefined && { height: decimalKnob(height, 'height') }),
            ...(hidden !== undefined && { hidden: boolean(hidden, 'knobs.ash.hidden') }),
        }, seededAsh(type, seed))
    })() : undefined
    const flora = type === 'fungal' && source.flora !== undefined ? (() => {
        const { caps, kinds, size, growth, thickness, ground, haze } = object(source.flora, 'knobs.flora')
        const grown = kinds === undefined ? undefined : [...new Set(list(kinds, 'knobs.flora.kinds', MOST_KINDS).map((kind, i) => oneOf(kind, CAP_KINDS, `knobs.flora.kinds[${i}]`)))]
        if (grown?.length === 0) throw new SceneRecipeError('expected at least 1 kind', 'knobs.flora.kinds')
        const decimalKnob = (value: unknown, key: string, limits: readonly [number, number]): number =>
            hundredths(inRange(finite(value, `knobs.flora.${key}`), limits, `knobs.flora.${key}`))
        return floraKnob(seed, {
            ...floraOf(seed),
            ...(caps !== undefined && { caps: decimalKnob(caps, 'caps', [0, 1]) }),
            ...(grown && { kinds: grown }),
            ...(size !== undefined && { size: decimalKnob(size, 'size', SIZE_LIMITS) }),
            ...(growth !== undefined && { growth: oneOf(growth, GROWTHS, 'knobs.flora.growth') }),
            ...(thickness !== undefined && { thickness: decimalKnob(thickness, 'thickness', THICKNESS_LIMITS) }),
            ...(ground !== undefined && { ground: oneOf(ground, GROUND_LOOKS, 'knobs.flora.ground') }),
            ...(haze !== undefined && { haze: decimalKnob(haze, 'haze', [0, 1]) }),
        })
    })() : undefined
    const hole = type === 'blackHole' && source.hole !== undefined ? validateHole(source.hole, seed) : undefined
    const rawAtmosphere = source.atmosphere === undefined ? undefined : boolean(source.atmosphere, 'knobs.atmosphere')
    const atmosphere = canHaveAtmosphere(type) && rawAtmosphere !== undefined && rawAtmosphere !== defaultAtmosphere(type)
        ? rawAtmosphere
        : undefined
    const knobs = {
        scale: inRange(hundredths(finite(source.scale, 'knobs.scale')), KNOB_LIMITS.scale, 'knobs.scale'),
        detail: integer(source.detail, 'knobs.detail', ...KNOB_LIMITS.detail),
        cover: source.cover === null ? null : inRange(hundredths(finite(source.cover, 'knobs.cover')), KNOB_LIMITS.cover, 'knobs.cover'),
        ringRoll: degrees('ringRoll'),
        ringPitch: degrees('ringPitch'),
        tip: degrees('tip', tipLimits(type)),
        pivot: degrees('pivot'),
        ...(atmosphere !== undefined && { atmosphere }),
        ...(ash && { ash }),
        ...(flora && { flora }),
        ...(hole && { hole }),
        ...(pulsar && { pulsar }),
        ...(rings.length && { rings }),
        ...(gas && { gas }),
        ...star,
        ...(buddy && { buddy }),
    }
    return isDefaultKnobs(knobs) ? undefined : knobs
}

const validateLights = (value: unknown): LightSource[] => list(value, 'body.lights', MAX_LIGHTS).map((entry, index) => {
    const path = `body.lights[${index}]`
    const source = object(entry, path)
    return {
        position: tuple(source.position, `${path}.position`, SCENE_RANGES.lightPosition),
        color: hexColor(source.color, `${path}.color`),
        intensity: inRange(hundredths(finite(source.intensity, `${path}.intensity`)), LIGHT_LIMITS.intensity, `${path}.intensity`),
        focus: inRange(Math.round(finite(source.focus, `${path}.focus`)), LIGHT_LIMITS.focus, `${path}.focus`),
        // Checked before rounding, which would pull 2.001 back in where links refuse it.
        falloff: source.falloff === undefined ? DEFAULT_FALLOFF
            : hundredths(inRange(finite(source.falloff, `${path}.falloff`), LIGHT_LIMITS.falloff, `${path}.falloff`)),
        on: boolean(source.on, `${path}.on`),
    }
})

const validateLook = (value: unknown): PlanetLook | undefined => {
    if (value === undefined) return undefined
    const source = object(value, 'look')
    const share = (key: keyof PlanetLook): number => inRange(hundredths(finite(source[key], `look.${key}`)), [0, 1], `look.${key}`)
    const look = { drama: share('drama'), tintStrength: share('tintStrength'), highlight: share('highlight') }
    return isDefaultLook(look) ? undefined : look
}

export const validateSceneRecipe = (value: unknown): SceneRecipeV3 => {
    const source = object(value, 'scene')
    if (source.schema !== SCENE_SCHEMA) throw new SceneRecipeError(`unsupported schema ${String(source.schema)}`, 'schema')
    const celestialType = oneOf(source.celestialType, Object.keys(PLANETS) as PlanetTypeId[], 'celestialType')
    const canvas = object(source.canvas, 'canvas')
    const width = integer(canvas.width, 'canvas.width', 1, MAX_EXPORT_DIMENSION)
    const height = integer(canvas.height, 'canvas.height', 1, MAX_EXPORT_DIMENSION)
    if (width * height > MAX_EXPORT_PIXELS) throw new SceneRecipeError(`canvas exceeds ${MAX_EXPORT_PIXELS} pixels`, 'canvas')
    const body = object(source.body, 'body')
    const seed = integer(source.seed, 'seed', 0)
    const pixels = integer(source.pixels, 'pixels', 1, MAX_EXPORT_DIMENSION)
    const palette = list(source.palette, 'palette', SCENE_LIMITS.paletteGroups).map((group, groupIndex) =>
        list(group, `palette[${groupIndex}]`, SCENE_LIMITS.paletteColors)
            .map((color, colorIndex) => hexColor(color, `palette[${groupIndex}][${colorIndex}]`)))
    const layerIds = new Set<string>()
    const layers = list(source.layers, 'layers', SCENE_LIMITS.layers).map((entry, index) => {
        const layer = object(entry, `layers[${index}]`)
        const id = text(layer.id, `layers[${index}].id`)
        if (layerIds.has(id)) throw new SceneRecipeError('duplicate layer identifier', `layers[${index}].id`)
        layerIds.add(id)
        return { id, visible: boolean(layer.visible, `layers[${index}].visible`) }
    })
    const knobs = validateKnobs(source.knobs, celestialType, seed)
    const look = validateLook(source.look)
    const bodyFields = {
        center: tuple(body.center, 'body.center'),
        phase: decimal(body.phase, 'body.phase'),
        rotation: inRange(wholeDegrees(finite(body.rotation, 'body.rotation')), TILT_LIMITS, 'body.rotation'),
        light: body.light === null ? null : tuple(body.light, 'body.light', SCENE_RANGES.lightPosition),
        ...(isStarType(celestialType) && body.ringClock !== undefined && { ringClock: tuple(body.ringClock, 'body.ringClock', [0, 20]) }),
    }
    const dither = boolean(source.dither, 'dither')
    const ditherMode = source.ditherMode === undefined ? undefined : oneOf(source.ditherMode, DITHER_MODES, 'ditherMode')
    const exportSource = object(source.export, 'export')
    const zoom = (value: unknown, path: string): ExportScale => {
        const scale = EXPORT_SCALES.find((each) => each === value)
        if (!scale) throw new SceneRecipeError(`expected one of ${EXPORT_SCALES.join(', ')}`, path)
        return scale
    }
    const animationScale = exportSource.animationScale === undefined ? 1 : zoom(exportSource.animationScale, 'export.animationScale')
    const recipe: SceneRecipeV3 = {
        schema: SCENE_SCHEMA,
        celestialType,
        canvas: { width, height },
        body: body.lights === undefined ? bodyFields : withLights(bodyFields, validateLights(body.lights)),
        seed,
        pixels,
        palette,
        layers,
        dither,
        ...(knobs && { knobs }),
        ...(look && { look }),
        backdrop: validateBackdrop(source.backdrop),
        export: {
            scale: zoom(exportSource.scale, 'export.scale'),
            ...(boolean(exportSource.zoomPicked ?? false, 'export.zoomPicked') && { zoomPicked: true as const }),
            ...(animationScale !== 1 && { animationScale }),
            frameCount: integer(exportSource.frameCount, 'export.frameCount', 1, SCENE_LIMITS.frameCount),
            columns: integer(exportSource.columns, 'export.columns', 1, SCENE_LIMITS.columns),
            margin: integer(exportSource.margin, 'export.margin', 0, SCENE_LIMITS.margin),
            startPhase: decimal(exportSource.startPhase, 'export.startPhase'),
            endPhase: decimal(exportSource.endPhase, 'export.endPhase'),
            direction: oneOf(exportSource.direction, ['forward', 'reverse', 'ping-pong'] as const, 'export.direction') as PlaybackDirection,
            ...(boolean(exportSource.counterclockwise ?? false, 'export.counterclockwise') && { counterclockwise: true as const }),
            framesPerSecond: inRange(finite(exportSource.framesPerSecond, 'export.framesPerSecond'), [MIN_FRAMES_PER_SECOND, MAX_FRAMES_PER_SECOND], 'export.framesPerSecond'),
        },
        effects: validateEffects(source.effects),
    }
    return dither && ditherMode ? withDither(recipe, ditherMode) : recipe
}
