import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
import { SCENE_LIMITS, SceneRecipeError, validateSceneRecipe } from './recipe'
import type { SceneRecipeV3 } from './types'
import { DEFAULT_KNOBS, defaultLight, type LightSource } from '../tsl/settings'
import { seededAsh } from '../tsl/ashSpec'
import { standingRing } from '../tsl/ring/spec'
import { DEFAULT_PULSAR } from '../tsl/pulsar/spec'
import { ditherModeOf, lightsOf, withDither, withLights } from './sceneLook'

const validRecipe = (): SceneRecipeV3 => ({
    schema: 'pixelplanetsplus-scene@3',
    celestialType: 'terranWet',
    canvas: { width: 128, height: 128 },
    body: {
        center: [0.5, 0.5],
        phase: 0,
        rotation: 0,
        light: [0.39, 0.39],
    },
    seed: 1,
    pixels: 128,
    palette: [['#112233', '#445566']],
    layers: [{ id: 'land', visible: true }],
    dither: true,
    backdrop: { base: { kind: 'transparent' }, stars: null },
    export: {
        scale: 1,
        frameCount: 1,
        columns: 1,
        margin: 0,
        startPhase: 0,
        endPhase: 1,
        direction: 'forward',
        framesPerSecond: 12,
    },
    effects: [{ id: 'grain', version: 1, enabled: true, parameters: { amount: 0.5 } }],
})

type MutableRecipe = Omit<SceneRecipeV3, 'canvas' | 'body' | 'palette' | 'layers' | 'export' | 'effects'> & {
    canvas: { width: number, height: number }
    body: { center: [number, number], phase: number, rotation: number, light: [number, number] | null }
    palette: string[][]
    layers: { id: string, visible: boolean }[]
    export: { scale: SceneRecipeV3['export']['scale'], animationScale?: SceneRecipeV3['export']['scale'], zoomPicked?: unknown, frameCount: number, columns: number, margin: number, startPhase: number, endPhase: number, direction: SceneRecipeV3['export']['direction'], framesPerSecond: number }
    effects: { id: string, version: number, enabled: boolean, parameters: Record<string, boolean | number | string> }[]
}

const invalidRecipe = (mutate: (recipe: MutableRecipe) => void): SceneRecipeV3 => {
    const recipe = structuredClone(validRecipe())
    mutate(recipe as MutableRecipe)
    return recipe
}

const expectSceneRecipeError = (callback: () => unknown): void => {
    try {
        callback()
        throw new Error('expected SceneRecipeError')
    } catch (error) {
        expect(error).toBeInstanceOf(SceneRecipeError)
    }
}

describe('scene recipe validation', () => {
    it('round trips three mixed rings and rejects a fourth', () => {
        const ring = standingRing()
        const rings = [ring, { ...ring, style: 'broken', shape: 0.85 }, { ...ring, style: 'ice', on: false }] as const
        const recipe = { ...validRecipe(), knobs: { ...DEFAULT_KNOBS, rings } }
        expect(validateSceneRecipe(JSON.parse(JSON.stringify(recipe))).knobs?.rings).toEqual(rings)
        expect(() => validateSceneRecipe({ ...recipe, knobs: { ...DEFAULT_KNOBS, rings: [...rings, ring] } })).toThrow('knobs.rings')
    })

    it("keeps a pulsar's settings only on a pulsar, and refuses one just outside its range", () => {
        const recipe = validRecipe()
        const pulsar = { ...DEFAULT_PULSAR, spin: 716 }
        expect(validateSceneRecipe({ ...recipe, knobs: { ...DEFAULT_KNOBS, pulsar } }).knobs).toBeUndefined()
        const own = { ...recipe, celestialType: 'pulsar' as const, layers: [{ id: 'Pulsar', visible: true }] }
        expect(validateSceneRecipe({ ...own, knobs: { ...DEFAULT_KNOBS, pulsar } }).knobs?.pulsar).toEqual(pulsar)
        expectSceneRecipeError(() => validateSceneRecipe({ ...own, knobs: { ...DEFAULT_KNOBS, pulsar: { ...pulsar, spin: 1500.004 } } }))
    })

    it('keeps a picked zoom and drops a false flag', () => {
        const recipe = validRecipe()
        expect(validateSceneRecipe({ ...recipe, export: { ...recipe.export, zoomPicked: true } }).export.zoomPicked).toBe(true)
        expect(validateSceneRecipe({ ...recipe, export: { ...recipe.export, zoomPicked: false as unknown as true } }).export).not.toHaveProperty('zoomPicked')
    })

    it('rounds every value to the precision links carry', () => {
        const recipe = validRecipe()
        recipe.body = { center: [0.123456, -0.654321], phase: 0.876543, rotation: 23.4, light: [0.333333, 0.666666] }
        recipe.backdrop = {
            base: { kind: 'gradient', phase: 0.777777 },
            stars: { seed: 42, density: 0.123456, brightness: 0.987654, starScale: 1.234567, specialStarMix: 0.456789 },
        }
        recipe.export = { ...recipe.export, startPhase: 0.111111, endPhase: 0.999999 }
        const rounded = {
            ...recipe,
            body: { center: [0.1235, -0.6543], phase: 0.8765, rotation: 23, light: [0.3333, 0.6667] },
            backdrop: {
                base: { kind: 'gradient', phase: 0.7778 },
                stars: { seed: 42, density: 0.1235, brightness: 0.9877, starScale: 1.2346, specialStarMix: 0.4568 },
            },
            export: { ...recipe.export, startPhase: 0.1111, endPhase: 1 },
        }
        expect(validateSceneRecipe(recipe)).toEqual(rounded)
        expect(validateSceneRecipe(rounded)).toEqual(rounded)
    })

    it.each([
        ['canvas dimension', invalidRecipe(recipe => { recipe.canvas.width = 32_769 })],
        ['canvas pixel count', invalidRecipe(recipe => { recipe.canvas = { width: 16_384, height: 16_385 } })],
        ['tilt', invalidRecipe(recipe => { recipe.body.rotation = 361 })],
        ['export scale', invalidRecipe(recipe => { recipe.export.scale = 5 as SceneRecipeV3['export']['scale'] })],
        ['export animation scale', invalidRecipe(recipe => { recipe.export.animationScale = 5 as SceneRecipeV3['export']['scale'] })],
        ['picked zoom flag', invalidRecipe(recipe => { recipe.export.zoomPicked = 'yes' })],
        ['palette color', invalidRecipe(recipe => { recipe.palette[0]![0] = '#12345' })],
        ['solid backdrop color', invalidRecipe(recipe => { recipe.backdrop = { base: { kind: 'solid', color: 'red' }, stars: null } })],
        ['duplicate layer ids', invalidRecipe(recipe => { recipe.layers.push({ id: 'land', visible: false }) })],
        ['non-finite effect parameter', invalidRecipe(recipe => { recipe.effects[0]!.parameters.amount = Infinity })],
        ['unknown celestial type', invalidRecipe(recipe => { recipe.celestialType = 'unknown' as SceneRecipeV3['celestialType'] })],
        ['another schema', { ...validRecipe(), schema: 'pixelplanetsplus-scene@1' as SceneRecipeV3['schema'] }],
        ['palette groups', invalidRecipe(recipe => { recipe.palette = Array.from({ length: SCENE_LIMITS.paletteGroups + 1 }, () => ['#000000']) })],
        ['palette colors', invalidRecipe(recipe => { recipe.palette = [Array.from({ length: SCENE_LIMITS.paletteColors + 1 }, () => '#000000')] })],
        ['layers', invalidRecipe(recipe => { recipe.layers = Array.from({ length: SCENE_LIMITS.layers + 1 }, (_, index) => ({ id: `layer-${index}`, visible: true })) })],
        ['effects', invalidRecipe(recipe => { recipe.effects = Array.from({ length: SCENE_LIMITS.effects + 1 }, (_, index) => ({ id: `e${index}`, version: 1, enabled: true, parameters: {} })) })],
        ['effect parameters', invalidRecipe(recipe => { recipe.effects[0]!.parameters = Object.fromEntries(Array.from({ length: SCENE_LIMITS.effectParameters + 1 }, (_, index) => [`p${index}`, 1])) })],
        ['long strings', invalidRecipe(recipe => { recipe.effects[0]!.id = 'x'.repeat(SCENE_LIMITS.textBytes + 1) })],
        ['frame counts', invalidRecipe(recipe => { recipe.export.frameCount = SCENE_LIMITS.frameCount + 1 })],
    ])('rejects %s', (_name, recipe) => {
        expectSceneRecipeError(() => validateSceneRecipe(recipe))
    })

    it.each([0, -12, 0.00001, 0.99999, 100.5, Infinity])('rejects %s frames per second', framesPerSecond => {
        expectSceneRecipeError(() => validateSceneRecipe(invalidRecipe(value => { value.export.framesPerSecond = framesPerSecond })))
    })

    describe('knobs', () => {
        it('drops default knobs', () => {
            expect(validateSceneRecipe({ ...validRecipe(), knobs: DEFAULT_KNOBS })).not.toHaveProperty('knobs')
        })

        it('keeps a non-default atmosphere only on eligible types', () => {
            const wet = validRecipe()
            expect(validateSceneRecipe({ ...wet, knobs: { ...DEFAULT_KNOBS, atmosphere: true } }).knobs?.atmosphere).toBe(true)
            expect(validateSceneRecipe({ ...wet, knobs: { ...DEFAULT_KNOBS, atmosphere: false } })).not.toHaveProperty('knobs')
            const islands = { ...wet, celestialType: 'islands' as const }
            expect(validateSceneRecipe({ ...islands, knobs: { ...DEFAULT_KNOBS, atmosphere: false } }).knobs?.atmosphere).toBe(false)
            expect(validateSceneRecipe({ ...islands, knobs: { ...DEFAULT_KNOBS, atmosphere: true } })).not.toHaveProperty('knobs')
            const star = { ...wet, celestialType: 'legacyStar' as const }
            expect(validateSceneRecipe({ ...star, knobs: { ...DEFAULT_KNOBS, atmosphere: true } })).not.toHaveProperty('knobs')
            expectSceneRecipeError(() => validateSceneRecipe({ ...wet, knobs: { ...DEFAULT_KNOBS, atmosphere: 'on' as unknown as boolean } }))
        })

        it('round-trips ash overrides against the seed and validates slider ranges', () => {
            const lava = { ...validRecipe(), celestialType: 'lavaWorld' as const }
            const base = seededAsh(lava.celestialType, lava.seed)
            const ash = { on: !base.on, amount: 0.2, count: 8, height: 0.30, hidden: true }
            const recipe = { ...lava, knobs: { ...DEFAULT_KNOBS, ash } }
            expect(validateSceneRecipe(JSON.parse(JSON.stringify(recipe)))).toEqual(recipe)
            expect(validateSceneRecipe({ ...lava, knobs: { ...DEFAULT_KNOBS, ash: base } }).knobs).toBeUndefined()
            expectSceneRecipeError(() => validateSceneRecipe({ ...lava, knobs: { ...DEFAULT_KNOBS, ash: { count: 9 } } }))
        })

        it('rounds every knob to the precision links carry', () => {
            const knobs = { scale: 1.21214, detail: 0, cover: 0.4567, ringRoll: 12.6, ringPitch: -0.4, tip: -0.4, pivot: 359.5 }
            expect(validateSceneRecipe({ ...validRecipe(), knobs }).knobs)
                .toEqual({ scale: 1.21, detail: 0, cover: 0.46, ringRoll: 13, ringPitch: 0, tip: 0, pivot: 360 })
        })

        it.each([
            { ...DEFAULT_KNOBS, scale: 0.32 },
            { ...DEFAULT_KNOBS, scale: Infinity },
            { ...DEFAULT_KNOBS, detail: 4 },
            { ...DEFAULT_KNOBS, detail: 0.5 },
            { ...DEFAULT_KNOBS, cover: 1.01 },
            { ...DEFAULT_KNOBS, ringRoll: 361 },
            { ...DEFAULT_KNOBS, ringPitch: -91 },
            { ...DEFAULT_KNOBS, tip: 61 },
            { ...DEFAULT_KNOBS, pivot: 361 },
            { ...DEFAULT_KNOBS, pivot: NaN },
            { scale: 1, detail: 0, cover: null },
        ])('rejects out-of-range knobs %o', knobs => {
            expectSceneRecipeError(() => validateSceneRecipe({ ...validRecipe(), knobs }))
        })
    })

    describe('lights and look', () => {
        const light = { position: [0.38, 0.16], color: '#ff9a3c', intensity: 1.25, focus: 45, falloff: 1.25, on: true } as const
        const lit = (lights: readonly LightSource[]): SceneRecipeV3 => {
            const recipe = validRecipe()
            return { ...recipe, body: withLights(recipe.body, lights) }
        }

        it.each([
            ['no lights', []],
            ['one restyled light', [light]],
            ['three lights, one off', [defaultLight([-0.11, -0.11]), light, { ...light, color: '#000000', on: false }]],
        ])('keeps %s', (_name, lights) => {
            const recipe = validateSceneRecipe(lit(lights))
            expect(lightsOf(recipe)).toEqual(lights)
            expect(recipe).toEqual(lit(lights))
        })

        it('stores one default light as its position alone', () => {
            const recipe = validRecipe()
            const spelledOut = { ...recipe, body: { ...recipe.body, light: null, lights: [defaultLight([0.39, 0.39])] } }
            expect(validateSceneRecipe(spelledOut)).toEqual(recipe)
        })

        it.each(['off', 'checker', 'bayer4', 'bayer8'] as const)('keeps %s dither with a look', mode => {
            const recipe = { ...withDither(validRecipe(), mode), look: { drama: 1, tintStrength: 0, highlight: 0.25 } }
            expect(validateSceneRecipe(recipe)).toEqual(recipe)
            expect(ditherModeOf(validateSceneRecipe(recipe))).toBe(mode)
        })

        it.each([
            ['a fourth light', { lights: [light, light, light, light] }],
            ['an intensity past the slider', { lights: [{ ...light, intensity: 3.01 }] }],
            ['a focus below 0', { lights: [{ ...light, focus: -1 }] }],
            ['a falloff past the slider', { lights: [{ ...light, falloff: 2.001 }] }],
            ['a color that is not hex', { lights: [{ ...light, color: 'red' }] }],
        ])('rejects %s', (_name, body) => {
            expectSceneRecipeError(() => validateSceneRecipe({ ...validRecipe(), body: { ...validRecipe().body, ...body } }))
        })
    })
})
