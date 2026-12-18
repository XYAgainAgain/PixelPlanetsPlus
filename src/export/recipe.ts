import {
    DITHER_MODES, KNOB_LIMITS, LIGHT_LIMITS, MAX_LIGHTS, SCENE_RANGES, TILT_LIMITS, hundredths, isDefaultKnobs, isDefaultLook, wholeDegrees,
    type LightSource, type PlanetKnobs, type PlanetLook,
} from '../tsl/settings'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import { DEFAULT_PULSAR, NUMBER_KNOBS, RANGES, STYLE_IDS, UNITS, samePulsar, type PulsarKnobs, type StyleId } from '../tsl/pulsar/spec'
import { withDither, withLights } from './sceneLook'
import { EXPORT_SCALES } from './types'
import type { BackdropBaseV2, BackdropStarsV2, BackdropV2, ExportEffectV1, ExportScale, PlaybackDirection, SceneRecipeV2, Vec2 } from './types'

export const SCENE_SCHEMA = 'pixelplanetsplus-scene@2' as const
export const MAX_EXPORT_DIMENSION = 32_768
export const MAX_EXPORT_PIXELS = 268_435_456
// Matches the controls' range
export const MIN_FRAMES_PER_SECOND = 1
export const MAX_FRAMES_PER_SECOND = 100
// Well above anything the app writes.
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
    const numbers = Object.fromEntries(NUMBER_KNOBS.map((key) => {
        const path = `knobs.pulsar.${key}`
        const [low, high] = RANGES[key]
        return [key, Math.round(inRange(finite(source[key], path), [low, high], path) * UNITS[key]) / UNITS[key] + 0]
    }))
    const pulsar = { style: source.style as StyleId, ...numbers } as PulsarKnobs
    return samePulsar(pulsar, DEFAULT_PULSAR) ? undefined : pulsar
}

/* Only the pulsar keeps its settings; other types drop them, as their links do. */
const validateKnobs = (value: unknown, type: PlanetTypeId): PlanetKnobs | undefined => {
    if (value === undefined) return undefined
    const source = object(value, 'knobs')
    const degrees = (key: 'ringRoll' | 'ringPitch' | 'roll' | 'pitch' | 'yaw'): number =>
        inRange(wholeDegrees(finite(source[key], `knobs.${key}`)), KNOB_LIMITS[key], `knobs.${key}`)
    const pulsar = type === 'pulsar' ? validatePulsar(source.pulsar) : undefined
    const knobs = {
        scale: inRange(hundredths(finite(source.scale, 'knobs.scale')), KNOB_LIMITS.scale, 'knobs.scale'),
        detail: integer(source.detail, 'knobs.detail', ...KNOB_LIMITS.detail),
        cover: source.cover === null ? null : inRange(hundredths(finite(source.cover, 'knobs.cover')), KNOB_LIMITS.cover, 'knobs.cover'),
        ringRoll: degrees('ringRoll'),
        ringPitch: degrees('ringPitch'),
        roll: degrees('roll'),
        pitch: degrees('pitch'),
        yaw: degrees('yaw'),
        ...(pulsar && { pulsar }),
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

export const validateSceneRecipe = (value: unknown): SceneRecipeV2 => {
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
    const knobs = validateKnobs(source.knobs, celestialType)
    const look = validateLook(source.look)
    const bodyFields = {
        center: tuple(body.center, 'body.center'),
        phase: decimal(body.phase, 'body.phase'),
        rotation: inRange(wholeDegrees(finite(body.rotation, 'body.rotation')), TILT_LIMITS, 'body.rotation'),
        light: body.light === null ? null : tuple(body.light, 'body.light', SCENE_RANGES.lightPosition),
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
    const recipe: SceneRecipeV2 = {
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
            framesPerSecond: inRange(finite(exportSource.framesPerSecond, 'export.framesPerSecond'), [MIN_FRAMES_PER_SECOND, MAX_FRAMES_PER_SECOND], 'export.framesPerSecond'),
        },
        effects: validateEffects(source.effects),
    }
    return dither && ditherMode ? withDither(recipe, ditherMode) : recipe
}
