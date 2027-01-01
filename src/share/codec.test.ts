import { beforeAll, describe, expect, it } from 'vitest'
import type { HoleKnobs } from '../tsl/blackHole/choice'
import { holeCode, loadHole } from '../tsl/blackHole/code'
import { SceneRecipeError, validateSceneRecipe, MAX_EXPORT_DIMENSION, MAX_EXPORT_PIXELS } from '../export/recipe'
import { ditherModeOf, withLights } from '../export/sceneLook'
import { openingZoom } from '../export/openingZoom'
import type { SceneRecipeV3 } from '../export/types'
import {
    DEFAULT_DITHER, DEFAULT_KNOBS, DEFAULT_LOOK, DITHER_MODES, KNOB_LIMITS, LIGHT_LIMITS, MAX_LIGHTS, SCENE_RANGES, type DitherMode, type LightSource, isStarType, tipLimits,
} from '../tsl/settings'
import { atmosphereActive, canHaveAtmosphere, defaultAtmosphere, seededAtmosphere } from '../tsl/atmosphereSpec'
import { seededAsh } from '../tsl/ashSpec'
import { seededFlora } from '../tsl/planets/fungalSpec'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import { BEAM_IDS, DEFAULT_PULSAR, LOOK_NAMES, NUMBER_KNOBS, RANGES, STYLE_IDS, lookOf, samePulsar, seededPulsar, type PulsarKnobs } from '../tsl/pulsar/spec'
import { SEEDED_FIT, seededRing, seededRings, standingDisk } from '../tsl/ring/seeded'
import { CURVED_KEYS, CURVES, HOST_RADIUS, PALETTES, STYLE_IDS as RING_STYLES, outerEdge, ringsFit, standingRing, type RingSpec } from '../tsl/ring/spec'
import { createRng } from '../rng'
import { DEFAULT_GAS, GAS_PRESETS, keepLocked, seededGiant } from '../tsl/planets/gasGiantSpec'
import { DISK_KNOBS, DISK_KNOB_IDS, DISK_LOOK_IDS, withDiskKnobs } from '../tsl/disk/spec'
import { BUDDY_IDS } from '../tsl/star/buddy'
import { snap } from '../tsl/star/follow'
import { seededBody } from '../tsl/seededBody'
import { HELD_IDS, SEEDED_STAR, type StarChoice } from '../tsl/star/choice'
import { PRESETS } from '../tsl/star/presets'
import { KNOBS } from '../tsl/star/spec'
import { ShareLinkError, decodeShare, defaultWorld, encodeShare, sharedNeeds, storedShare, typeField, type SharedWorld } from './codec'
import { codeLink, readShareLink, worldLink } from './links'
import { SHARE_TYPES, abilitiesOf, defaultColors, layerNames, randomPalettes, seededCover, standingLight } from './planets'
import { MAX_PAYLOAD, MAX_STORED, createReader, createWriter } from './stream'
import { modelOf, type AnyChoice } from '../tsl/star/family'
import { bodyOf, deadChoice, starChoice } from '../tsl/group/cast'
import { settleLaps } from '../tsl/group/stories'
import { REAL_IDS, SHAPE_IDS, STORY_IDS, type System } from '../tsl/group/system'
import { loadSystems, systemCode } from '../tsl/group/systems'
import { HELD_IDS as DEAD_HELD, SEEDED_DEAD, type DeadChoice } from '../tsl/deadStar/choice'
import { LOOKS } from '../tsl/deadStar/looks/spec'
import { PRESETS as DEAD_PRESETS } from '../tsl/deadStar/presets'
import { KINDS as DEAD_KINDS, KIND_IDS as DEAD_KIND_IDS, KNOBS as DEAD_KNOBS } from '../tsl/deadStar/spec'

beforeAll(async () => { await Promise.all([loadSystems(), loadHole()]) })

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`
const aberration = (enabled: boolean): SceneRecipeV3['effects'] => [{ id: 'chromaticAberration', version: 1, enabled, parameters: {} }]
const starsFor = (seed: number) => ({ seed, density: 1, brightness: 1, starScale: 1, specialStarMix: 0.5 })

// On a framed world, fringes and the recipe's dither are the export's
interface Rest { speed?: number, framed?: boolean, fringes?: boolean, livePhase?: number, liveFringes?: boolean, liveDither?: DitherMode }

const draft = (type: PlanetTypeId, seed: number, edits: Partial<SceneRecipeV3> = {}, body: Partial<SceneRecipeV3['body']> = {}, { speed = -0.1, framed = false, fringes = true, livePhase = 0, liveFringes = fringes, liveDither }: Rest = {}): SharedWorld => {
    const standing = standingLight(type)
    const recipe: SceneRecipeV3 = {
        schema: 'pixelplanetsplus-scene@3',
        celestialType: type,
        canvas: { width: 1920, height: 1080 },
        body: { center: [0.5, 0.5], phase: 0, rotation: 0, light: standing && [standing[0] / 1e4, standing[1] / 1e4], ...body },
        seed,
        pixels: 100,
        palette: [defaultColors(type, seed).map(hex)],
        layers: layerNames(type).map((id) => ({ id, visible: true })),
        dither: true,
        backdrop: { base: { kind: 'transparent' }, stars: starsFor(seed) },
        export: { scale: 1, ...(isStarType(type) || type === 'blackHole' ? { frameCount: 240, columns: 16 } : { frameCount: 60, columns: 8 }), margin: 0, startPhase: 0, endPhase: 1, direction: 'forward', framesPerSecond: 12 },
        effects: aberration(fringes),
        ...edits,
    }
    return framed
        ? { speed, aberration: liveFringes, framed, livePhase, liveDither: liveDither ?? ditherModeOf(recipe), recipe }
        : { speed, aberration: fringes, framed, recipe }
}
// Automatic zoom unless the fixture gives export settings; a differing zoom counts as picked
const world = (...args: Parameters<typeof draft>): SharedWorld => {
    const made = draft(...args)
    const { recipe } = made
    const automatic = openingZoom(recipe.celestialType, recipe.pixels, recipe.canvas, recipe.knobs, recipe.seed)
    const settings = args[2]?.export ? recipe.export : { ...recipe.export, scale: automatic }
    const picked = settings.zoomPicked || settings.scale !== automatic
    return { ...made, recipe: { ...recipe, export: { ...settings, ...(picked && { zoomPicked: true }), ...((made.speed > 0 || (made.speed === 0 && recipe.celestialType === 'blackHole' && holeCode().holeOf(recipe.seed, recipe.knobs).back)) && { counterclockwise: true }) } } }
}

// Mirrors DIGITS in stream.ts
const bits = (payload: string): number =>
    [...payload].reduce((value, digit) => value * 62n + BigInt('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.indexOf(digit)), 0n).toString(2).length

const roundTrip = (source: SharedWorld): string => {
    const payload = encodeShare(source)
    expect(decodeShare(payload)).toEqual(source)
    expect(validateSceneRecipe(source.recipe)).toEqual(source.recipe)
    return payload
}

const light = (position: readonly [number, number], edits: Partial<LightSource> = {}): LightSource =>
    ({ position, color: '#ffffff', intensity: 1, focus: 20, falloff: 0.5, on: true, ...edits })

it('round-trips Lava World ash overrides and omits the other seeded fields', () => {
    const ash = { amount: 0.41, count: 1, height: 0.3, hidden: true }
    roundTrip(world('lavaWorld', 42, { knobs: { ...DEFAULT_KNOBS, ash } }))
    roundTrip(world('lavaWorld', 42, { knobs: { ...DEFAULT_KNOBS, ash: { on: !seededAsh('lavaWorld', 42).on } } }))
})
it('round-trips what grows on a Fungal World, and refuses it elsewhere or out of range', () => {
    for (const flora of [{ caps: 0 }, { caps: 0.31, growth: 'meadow', size: 0.25 }, { growth: 'groves', thickness: 4, kinds: ['coral', 'toadstool', 'cup'] }, { thickness: 0.5, ground: 'blisters', kinds: ['toadstool'], haze: 1 }] as const) roundTrip(world('fungal', 42, { knobs: { ...DEFAULT_KNOBS, flora } }))
    roundTrip(world('fungal', 42, { knobs: { ...DEFAULT_KNOBS, ash: { on: !seededAsh('fungal', 42).on, count: 1 } } }))
    const { knobs, ...bare } = defaultWorld('fungal', 42).recipe
    expect(knobs?.flora).toBeUndefined()
    expect(() => validateSceneRecipe({ ...bare, knobs: { ...DEFAULT_KNOBS, flora: { caps: 1.2 } } })).toThrow()
    expect(validateSceneRecipe({ ...bare, knobs: { ...DEFAULT_KNOBS, flora: seededFlora(42) } }).knobs).toBeUndefined()
    expect(validateSceneRecipe({ ...bare, celestialType: 'islands', layers: [], knobs: { ...DEFAULT_KNOBS, flora: { caps: 0.5 } } }).knobs).toBeUndefined()
})
const THREE_LIGHTS = [
    light([-0.2134, -0.1987], { color: '#ffe2b0', intensity: 1.35, focus: 45 }),
    light([0.3821, 0.1604], { color: '#ff9a3c', intensity: 0.8, focus: 60 }),
    light([-0.2, 0.45], { color: '#4dd2ff', intensity: 2.2, focus: 5 }),
]
const custom = (count: number): string[] => Array.from({ length: count }, (_, index) => hex((index * 0x123457 + 0x0f1e2d) & 0xffffff))

const ISLAND_EDITS: Partial<SceneRecipeV3> = {
    pixels: 180,
    palette: [custom(14)],
    layers: layerNames('islands').map((id, index) => ({ id, visible: index !== 2 })),
    knobs: { ...DEFAULT_KNOBS, scale: 1.5, detail: 2, cover: 0.9 },
    look: { drama: 0.1, tintStrength: 0.2, highlight: 0.3 },
    ditherMode: 'bayer8',
    backdrop: { base: { kind: 'solid', color: '#102030' }, stars: { seed: 7, density: 1.2345, brightness: 0.5, starScale: 2.25, specialStarMix: 0.75 } },
}
const BUSY_EXPORT: Partial<SceneRecipeV3> = {
    canvas: { width: 3840, height: 2160 },
    export: { scale: 4, animationScale: 2, frameCount: 120, columns: 12, margin: 2, startPhase: 0.125, endPhase: 0.875, direction: 'ping-pong', framesPerSecond: 24 },
}

const anyStarWorld = (type: 'star' | 'deadStar', seed: number, choice: AnyChoice, edits: Partial<SceneRecipeV3> = {}, knobs: object = {}, rest: Rest = {}): SharedWorld => {
    const { tilt, tip, pivot, scale, detail } = seededBody(type, seed, false, choice)
    const palette = defaultColors(type, seed, choice).map(hex)
    const rings = seededRings(type, seed, palette, choice)
    return world(type, seed, { palette: [palette], knobs: { ...DEFAULT_KNOBS, tip, pivot, scale, detail, ...(rings.length && { rings }), ...knobs, [type === 'star' ? 'star' : 'dead']: choice }, ...edits }, { rotation: tilt }, rest)
}
const starWorld = (seed: number, star: StarChoice, ...rest: [edits?: Partial<SceneRecipeV3>, knobs?: object, rest?: Rest]): SharedWorld => anyStarWorld('star', seed, star, ...rest)
const deadWorld = (seed: number, dead: Partial<DeadChoice>, ...rest: [edits?: Partial<SceneRecipeV3>, knobs?: object, rest?: Rest]): SharedWorld => anyStarWorld('deadStar', seed, { ...SEEDED_DEAD, ...dead }, ...rest)
const MOVED_STAR: StarChoice = {
    preset: 'etaCarinae', kind: 'normal', kelvin: 45000, luminosity: 0.37, color: 'impossible', trueColor: true, look: 'cloudDeck', second: 'mommyship', mix: 0.29, corona: 'Envelope',
    held: Object.fromEntries(HELD_IDS.map((id, index) => [id, KNOBS[id].range[index % 2]])),
}

describe('share payloads', () => {
    // A changed payload here breaks every shared link and code
    it.each([
        ['1 default planet', defaultWorld('islands', 149804), 'JSmaw'],
        ['2 typical', world('lavaWorld', 149804, { pixels: 256, knobs: { ...DEFAULT_KNOBS, scale: 1.5 } }, { rotation: 23 }), '3KJawCfeUcvkAAqlu'],
        ['2b typical, odd pixels', world('lavaWorld', 149804, { pixels: 180, knobs: { ...DEFAULT_KNOBS, scale: 1.5 } }, { rotation: 23 }), 'DjsuWKJzCDq1DjnLKc'],
        ['3 custom palette', world('islands', 149804, { palette: [custom(14)] }), '4vDoiSBFORf5TLR3JbuhikRJEAgvyjLS4iNHqoYcmPuSl5X3y1l8Wo3Fgvrn6lV7ziwpMWS0I'],
        ['3b random palette', world('islands', 149804, { palette: [randomPalettes('islands', 149804, 5)[4]!.map(hex)] }), '1iU73tUcTqUPMHbLLm'],
        ['3c two colors edited', world('islands', 149804, { palette: [defaultColors('islands', 149804).map((color, index) => hex(index === 3 ? 0x123456 : index === 9 ? 0xabcdef : color))] }), '4ZPRzAuh9Qx2LSJlktEK4IoqZwg'],
        ['4 three lights', world('islands', 149804, {}, { light: null, lights: THREE_LIGHTS }), '5NwKfrmu8c4qaFEN61LTezN0UqSVbtulcbvELWdYSGcnkpfhxnQboo'],
        ['5a everything, live', world('islands', 149804, ISLAND_EDITS, { rotation: 23, phase: 0.1234, light: null, lights: THREE_LIGHTS }, { speed: 0, fringes: false }), 'FyMV9QZnAFVdVJlMpwptzvzK06QLISU2oj5IvpembsSlmDpcLM53DAn9vd81WH1OmcLsvKbi9QAqVdPzjCnSvcyjgszpVqucqBF1TBILq0EG3Cs6g3F2Dwbr9VqbTucOChK1UKa9JZJ7C'],
        ['5b everything, composer', world('islands', 149804, { ...ISLAND_EDITS, ...BUSY_EXPORT }, { center: [0.4321, 0.6], rotation: 23, phase: 0.1234, light: null, lights: THREE_LIGHTS }, { speed: 0.35, framed: true, fringes: false }), '1bUzeHmZvB9Dpua46FAoleg0LWR5j0mmvTfdwiRCAnoKb9bsiszP32vx4O8tdOLpGtqhgAS21xCrcECHNpvvAcSGqZK5N1te0QdwSL9mYVzCGTYu556sRQYCJkMePg1YfceR0w0SvAAOZFBvaRiDus3GYWQpUX2FklRoGh5W'],
        ['6 the last star preset', starWorld(48, { ...SEEDED_STAR, preset: 'The Loopiest Lady' }), '1Hw3CwkPC'],
    ])('keeps %s', (_name, source, payload) => {
        expect(roundTrip(source)).toBe(payload)
    })

    it('keeps a ring to its exact values, and drops one from a type without a ring', () => {
        const ring = { ...standingRing(), roll: 33, pitch: -12, speed: -0.4, colors: PALETTES.ice }
        const ringed = world('legacyRingedGasGiant', 149804, { knobs: { ...DEFAULT_KNOBS, rings: [ring] } })
        roundTrip(ringed)
        roundTrip(world('legacyRingedGasGiant', 149804, {
            knobs: { ...DEFAULT_KNOBS, rings: [{ ...ring, style: 'braid', thickness: 0.3 }] },
        }))
        roundTrip(world('legacyRingedGasGiant', 149804, {
            knobs: { ...DEFAULT_KNOBS, rings: [{ ...ring, style: 'ice', detail: 0.75, thickness: 0 }] },
        }))
        roundTrip(world('legacyRingedGasGiant', 149804, {
            knobs: { ...DEFAULT_KNOBS, rings: [{ ...ring, style: 'ice', detail: 0.75, thickness: 0.35, pitch: 4 }] },
        }))
        roundTrip(starWorld(9, { ...SEEDED_STAR, preset: 'betelgeuse' }, {}, { rings: [ring, { ...ring, style: 'broken', on: false }] }))
        const read = decodeShare(encodeShare(ringed)).recipe.knobs!.rings![0]!
        expect([read.distance, read.width, read.scale]).toEqual([0.238, 0.843, 0.0714])
        expect(decodeShare(encodeShare(world('legacyStar', 5, { knobs: { ...DEFAULT_KNOBS, rings: [ring] } }))).recipe.knobs).toBeUndefined()
        expect(() => encodeShare(world('islands', 1, { knobs: { ...DEFAULT_KNOBS, rings: [{ ...ring, width: 8.01 }] } }))).toThrow(RangeError)
    })

    it.each(['rubble', 'broken', 'bands'] as const)('keeps Shape on a %s ring', (style) => {
        const ring = { ...standingRing(), style, shape: 0.87 }
        const source = world('islands', 34, { knobs: { ...DEFAULT_KNOBS, rings: [ring] } })
        expect(decodeShare(roundTrip(source)).recipe.knobs?.rings?.[0]).toEqual(ring)
    })

    it('opens a Gas Giant and a Pulsar as their seed\'s, and keeps knobs, a removed ring, and the legacy giants', () => {
        const hexes = (seed: number) => defaultColors('gasGiant1', seed).map(hex)
        for (let seed = 0; seed < 300; seed += 1) {
            const opened = defaultWorld('gasGiant1', seed)
            roundTrip(opened)
            const giant = seededGiant(seed)
            expect(opened.recipe.knobs).toMatchObject({ gas: giant.gas, scale: giant.scale, detail: giant.detail, tip: giant.tip, cover: null })
            expect(atmosphereActive('gasGiant1', opened.recipe.knobs)).toBe(seededAtmosphere('gasGiant1', seed))
            expect([opened.recipe.body.rotation, opened.recipe.knobs?.rings ?? []]).toEqual([giant.tilt, seededRings('gasGiant1', seed, hexes(seed))])
            roundTrip(defaultWorld('pulsar', seed))
            expect(defaultWorld('pulsar', seed).recipe.knobs?.pulsar).toEqual(seededPulsar(seed))
            const ring = seededRing(seed, 0, hexes(seed), 'islands', { equatorial: seed % 2 === 0, pitch: 12, on: true, shadow: true })
            roundTrip(world('islands', seed, { knobs: { ...DEFAULT_KNOBS, rings: [ring] } }))
            expect(ringsFit([ring], SEEDED_FIT.pixels, SEEDED_FIT.cells)).toBe(true)
        }
        const kept = { ...DEFAULT_GAS, bands: 3, storm: 0.9 }
        const next = seededGiant(9).gas
        const bandKeys = ['bands', 'banding', 'curl', 'swirls', 'swirlSize', 'streaks', 'contrast', 'haze'] as const
        const bandsOf = (gas: typeof next) => Object.fromEntries(bandKeys.map((key) => [key, gas[key]]))
        expect(keepLocked(next, kept, (section) => section === 'bands')).toEqual({ ...next, ...bandsOf(kept) })
        expect(keepLocked(next, kept, (section) => section !== 'bands')).toEqual({ ...kept, ...bandsOf(next) })
        expect(keepLocked(next, undefined, () => true)).toBe(next)
        const standing = GAS_PRESETS['Standing Giant']
        const gas = { ...DEFAULT_GAS, bands: 24, swirlSize: 0.35, stormLon: -180, poleSides: 6 }
        roundTrip(world('gasGiant1', 5, { knobs: { ...DEFAULT_KNOBS, gas, tip: -90 } }))
        roundTrip(world('gasGiant1', 5, { knobs: { ...DEFAULT_KNOBS, gas } }))
        for (const ring of [{ ...standing.ring!, equatorial: false, roll: 15, pitch: 20 }, { ...standing.ring!, on: false }]) {
            roundTrip(world('gasGiant1', 5, { knobs: { ...DEFAULT_KNOBS, rings: [ring] } }, { rotation: 320 }))
        }
        expect(decodeShare(roundTrip(world('gasGiant1', 5))).recipe.knobs).toBeUndefined()
        expect(() => encodeShare(world('gasGiant1', 5, { knobs: { ...DEFAULT_KNOBS, gas: { ...gas, poleSides: 2 } } }))).toThrow(RangeError)
        expect(decodeShare(encodeShare(world('islands', 5, { knobs: { ...DEFAULT_KNOBS, gas } }))).recipe.knobs).toBeUndefined()
        for (const type of ['legacyGasGiant', 'legacyRingedGasGiant'] as const) roundTrip(world(type, 5))
    })

    it('spends one bit on a plain star and only the header on a preset', () => {
        const headed = bits(encodeShare(defaultWorld('galaxy', 1))) + 1
        for (let seed = 0; seed < 2000; seed += 1) expect(bits(roundTrip(defaultWorld('star', seed)))).toBe(headed)
        for (const { id, settings: { seed, kind } } of PRESETS) {
            const star = { ...SEEDED_STAR, preset: id }
            const plain = bits(roundTrip(starWorld(seed, star)))
            expect(plain, id).toBe(headed + 19)
            roundTrip(starWorld(seed, { ...star, kind }))
            expect(bits(roundTrip(starWorld(seed, star, { palette: [randomPalettes('star', seed, 3, star)[2]!.map(hex)] }))), id).toBeLessThan(plain + 24)
        }
    }, 20_000)

    it('keeps every story, real system, and hand edit of a group, and spends nothing on what its seed gives', () => {
        const grouped = (type: 'star' | 'deadStar', seed: number, group: System, rest: Partial<SceneRecipeV3> = {}): SharedWorld => {
            const { recipe, ...world } = defaultWorld(type, seed)
            const colors = modelOf(type).rest(seed, group.bodies[0]!.choice).colors
            return { ...world, recipe: { ...recipe, palette: [[...colors]], body: { ...recipe.body, rotation: 350 }, knobs: { ...DEFAULT_KNOBS, tip: 12, pivot: 40, group }, ...rest } }
        }
        const kept = (world: SharedWorld): string => {
            const payload = encodeShare({ ...world, recipe: validateSceneRecipe(structuredClone(world.recipe)) })
            const { export: _, ...recipe } = decodeShare(payload).recipe
            expect(world.recipe).toMatchObject(recipe)
            expect(recipe.knobs).toEqual(world.recipe.knobs)
            expect(sharedNeeds(payload)).toEqual({ type: world.recipe.celestialType, group: true })
            return payload
        }
        for (const type of ['star', 'deadStar'] as const) for (const story of STORY_IDS) for (const shape of SHAPE_IDS) kept(grouped(type, 1234, systemCode().openingOf(type, 1234, story, shape).system))
        for (const id of REAL_IDS) {
            const { system } = systemCode().openingOf('star', 0, id, 'pair')
            expect(kept(grouped('star', system.bodies[0]!.seed, system)).length).toBeLessThan(20)
        }
        const plain = bits(encodeShare(defaultWorld('star', 7)))
        expect(bits(kept(defaultWorld('star', 8)))).toBe(plain)
        const alone = { ...defaultWorld('star', 8), recipe: { ...defaultWorld('star', 8).recipe, knobs: undefined } } as SharedWorld
        expect(sharedNeeds(encodeShare(alone))).toEqual({ type: 'star', group: false })
        expect(decodeShare(encodeShare(alone)).recipe.knobs?.group).toBeUndefined()

        const [, close] = systemCode().openingOf('star', 9, 'twins', 'triple').system.centers
        const bodies = [
            { ...bodyOf({ id: 'a', type: 'star', seed: 9, circles: 'ab', choice: starChoice({ ...MOVED_STAR }) }), size: 0.5, hand: { scale: 0.33, detail: -2, cover: 0.5, tilt: 360, tip: -90, pivot: 359 }, shift: { spin: 0.25 } },
            { ...bodyOf({ id: 'b', type: 'deadStar', seed: 2 ** 40, circles: 'ab', choice: deadChoice({ kind: 'magnetar' }) }), radius: 0.000017123, mass: 1.2346, shift: { phase: 0.9999, spin: 0.0001 } },
            { ...bodyOf({ id: 'c', type: 'star', seed: 77, circles: 'abc' }), colors: custom(12) },
        ] as const
        const centers = [{ id: 'abc', circles: null, shape: 'pair', distance: 5.99, eccentricity: 0.6, swing: 359, start: 0.999, laps: 1 }, { ...close!, eccentricity: 0.01 }] as const
        const loaded = grouped('star', 9, settleLaps({ from: 'spill', bodies, centers, stream: 0.37, streamLook: 'braid', novaLook: 'knots' }), { palette: [custom(12)] })
        kept(loaded)
        const disk = { ...standingDisk('star', 9, custom(12)), colors: custom(6) as unknown as RingSpec['colors'], equatorial: false, roll: 359, pitch: -90 }
        const rings = [{ ...disk, circles: 'a', shift: 19.9999 }, { ...disk, circles: 'b' }, { ...disk, circles: 'all', shift: 0.0001 }]
        const ringed: SharedWorld = { ...loaded, recipe: { ...loaded.recipe, knobs: { ...loaded.recipe.knobs!, rings } } }
        kept(ringed)
        const painted = { ...ringed.recipe.knobs!.group!, bodies: [bodies[0], ...bodies.slice(1).map((body) => ({
            ...body, colors: modelOf(body.type).slots.map(() => '#123456'), choice: body.type === 'star' ? starChoice(MOVED_STAR) : deadChoice({ held: Object.fromEntries(DEAD_HELD.map((id) => [id, DEAD_KNOBS[id].range[0]])) }),
            hand: bodies[0].hand, radius: 1.2345, mass: 1.2345,
        }))] }
        const moved = Object.fromEntries(CURVED_KEYS.map((key) => [key, CURVES[key].read(777)]))
        const busy: SharedWorld = { ...ringed, framed: true, livePhase: 0.4321, liveDither: 'off', recipe: { ...ringed.recipe, ...BUSY_EXPORT, knobs: { ...ringed.recipe.knobs!, group: painted, rings: rings.map((ring) => ({ ...ring, ...moved })) } } }
        const long = encodeShare(busy)
        expect(long.length).toBeLessThanOrEqual(MAX_PAYLOAD)
        expect(encodeShare(decodeShare(long))).toBe(long)
        const stored = storedShare(long)!
        expect(long.length).toBeGreaterThan(MAX_STORED)
        expect(stored.length).toBeLessThanOrEqual(MAX_STORED)
        expect(decodeShare(stored).recipe.knobs!.rings).toMatchObject(rings.map(({ disk, circles }) => ({ disk, circles })))
        const worn = defaultWorld('deadStar', 618)
        const [rubble] = worn.recipe.knobs!.rings!
        const finer = encodeShare({ ...worn, recipe: { ...worn.recipe, knobs: { ...worn.recipe.knobs!, rings: [{ ...rubble!, shape: rubble!.shape + 1e-5 }] } } })
        expect(decodeShare(finer).recipe.knobs!.rings).toEqual([rubble])
        expect(() => validateSceneRecipe({ ...ringed.recipe, knobs: { ...ringed.recipe.knobs, rings: [rings[0], rings[0]] } })).toThrow(SceneRecipeError)
        for (const past of [{ stream: 1.01 }, { from: 'nobody' }, { from: 'algol' }, { novaLook: 'boom' }, { centers: [{ ...centers[0], eccentricity: 0.61 }, close] }, { bodies: bodies.slice(0, 2) }]) {
            const outside = { ...loaded.recipe, knobs: { ...loaded.recipe.knobs, group: { ...loaded.recipe.knobs!.group, ...past } } }
            expect(() => validateSceneRecipe(outside), JSON.stringify(past)).toThrow(SceneRecipeError)
        }
    })

    it('keeps a star with every control moved, and refuses a value past its slider', () => {
        const { look: _look, knobs: _knobs, ...edits } = ISLAND_EDITS
        const loaded = starWorld(999_999, MOVED_STAR, {
            ...edits, ...BUSY_EXPORT, palette: [custom(12)], layers: layerNames('star').map((id) => ({ id, visible: id === 'Surface' })),
        }, { scale: 0.33, detail: 3, cover: 1, tip: -90, pivot: 360 }, { framed: true, fringes: false })
        expect(roundTrip(loaded).length).toBeLessThan(MAX_PAYLOAD / 2)
        roundTrip({ ...loaded, recipe: { ...loaded.recipe, body: { ...loaded.recipe.body, ringClock: [19.9999, 0.25] } } })
        for (const id of HELD_IDS) for (const value of KNOBS[id].range.slice(0, 2)) roundTrip(starWorld(3, { ...SEEDED_STAR, held: { [id]: value } }))
        for (const rotation of [-0.3, 0, 0.7, 2.9]) roundTrip(starWorld(3, { ...SEEDED_STAR, held: { rotation } }))

        const rounded = starWorld(3, { ...SEEDED_STAR, mix: 0.001, held: { rotation: -0.04, pulse: 0.123 } })
        const { star } = decodeShare(encodeShare(rounded)).recipe.knobs!
        expect(star).toEqual({ ...SEEDED_STAR, held: { rotation: 0, pulse: 0.12 } })
        expect(validateSceneRecipe(rounded.recipe).knobs!.star).toEqual(star)

        for (const past of [
            { held: { churn: 12.01 } }, { held: { reach: NaN } }, { kelvin: 2379 }, { kind: 'carbon', kelvin: 5770 }, { luminosity: -0.001 }, { mix: 1.001 },
            { preset: 'nobody' }, { kind: 'quasar' }, { color: 'plaid' }, { look: 'opus' }, { corona: 'Halo' },
        ]) {
            const star = { ...SEEDED_STAR, kind: 'normal', ...past } as StarChoice
            const outside = { ...loaded, recipe: { ...loaded.recipe, knobs: { ...DEFAULT_KNOBS, star } } }
            expect(() => encodeShare(outside), JSON.stringify(past)).toThrow(RangeError)
            expect(() => validateSceneRecipe(outside.recipe), JSON.stringify(past)).toThrow(SceneRecipeError)
        }
        const elsewhere = world('islands', 5, { knobs: { ...DEFAULT_KNOBS, star: MOVED_STAR } })
        expect([decodeShare(encodeShare(elsewhere)).recipe.knobs, validateSceneRecipe(elsewhere.recipe).knobs]).toEqual([undefined, undefined])
        expect(validateSceneRecipe({ ...elsewhere.recipe, celestialType: 'star', knobs: { ...DEFAULT_KNOBS, star: SEEDED_STAR } }).knobs).toBeUndefined()
    })

    it('spends one bit on a plain dead star, and keeps every seed, kind, and preset', () => {
        const headed = bits(encodeShare(defaultWorld('deadStar', 1)))
        for (let seed = 0; seed < 2000; seed += 1) {
            expect(bits(roundTrip(defaultWorld('deadStar', seed)))).toBe(headed)
            for (const kind of DEAD_KIND_IDS) roundTrip(deadWorld(seed, { kind }))
        }
        for (const { id, settings: { seed } } of DEAD_PRESETS) expect(bits(roundTrip(deadWorld(seed, { preset: id }))), id).toBe(headed + 15)
    }, 60_000)

    it('keeps a dead star with every control moved, and refuses a value past its slider', () => {
        for (const id of DEAD_HELD) for (const value of DEAD_KNOBS[id].range.slice(0, 2)) roundTrip(deadWorld(3, { held: { [id]: value } }))
        for (const kind of DEAD_KIND_IDS) for (const kelvin of DEAD_KINDS[kind].kelvin) roundTrip(deadWorld(3, { kind, kelvin }))
        for (const [part, looks] of Object.entries(LOOKS)) for (const id of Object.keys(looks)) roundTrip(deadWorld(3, { looks: { [part]: id } }))
        const { look: _look, knobs: _knobs, ...edits } = ISLAND_EDITS
        const moved = {
            preset: 'sgr1806', kind: 'magnetar', kelvin: 9_999_999, color: 'impossible', trueColor: true, looks: { ripples: 'silk', crystal: 'kintsugi', neutron: 'liquid', crust: 'plates', glow: 'sparkle' },
            held: Object.fromEntries(DEAD_HELD.map((id, index) => [id, DEAD_KNOBS[id].range[index % 2]])),
        } as const
        const loaded = deadWorld(999_999, moved, {
            ...edits, ...BUSY_EXPORT, palette: [custom(14)], layers: layerNames('deadStar').map((id) => ({ id, visible: id === 'Surface' })),
        }, { scale: 0.33, detail: 3, cover: 1, tip: -90, pivot: 360, rings: [standingDisk('deadStar', 5, []), standingRing(), standingRing()] }, { framed: true, fringes: false })
        roundTrip(loaded)

        for (const past of [
            { held: { size: 5 } }, { held: { size: 0.07 } }, { held: { quakes: NaN } }, { kind: 'neutronStar', kelvin: 20_000 }, { preset: 'nobody' }, { kind: 'normal' }, { color: 'plaid' },
            { looks: { crust: 'halo' } }, ...DEAD_HELD.flatMap((id) => { const [low, high, step] = DEAD_KNOBS[id].range; return [{ held: { [id]: low - step } }, { held: { [id]: high + step } }] }),
        ]) {
            const outside = { ...loaded, recipe: { ...loaded.recipe, knobs: { ...DEFAULT_KNOBS, dead: { ...SEEDED_DEAD, ...past } as DeadChoice } } }
            expect(() => encodeShare(outside), JSON.stringify(past)).toThrow(RangeError)
            expect(() => validateSceneRecipe(outside.recipe), JSON.stringify(past)).toThrow(SceneRecipeError)
        }
        for (const type of ['star', 'islands'] as const) expect(validateSceneRecipe({ ...world(type, 5).recipe, knobs: { ...DEFAULT_KNOBS, dead: { ...SEEDED_DEAD, ...moved } } }).knobs).toBeUndefined()
        expect(() => validateSceneRecipe({ ...loaded.recipe, knobs: { ...DEFAULT_KNOBS, dead: { preset: null, kind: 'seeded', kelvin: null, color: 'seeded', trueColor: false } as unknown as DeadChoice } })).toThrow('knobs.dead.looks')
    })

    it('keeps the scale buddy on both star types, and drops it from a planet', () => {
        for (const type of ['star', 'deadStar'] as const) for (const on of [true, false]) for (const pick of [null, ...BUDDY_IDS]) for (const exported of [true, false]) {
            if (on || pick || exported) roundTrip(world(type, 3, { knobs: { ...DEFAULT_KNOBS, buddy: { on, pick, exported } } }))
        }
        expect(validateSceneRecipe(world('islands', 3, { knobs: { ...DEFAULT_KNOBS, buddy: { on: true, pick: null, exported: true } } }).recipe).knobs).toBeUndefined()
        expect(() => validateSceneRecipe({ ...world('star', 3).recipe, knobs: { ...DEFAULT_KNOBS, buddy: { on: true, pick: 'moon' as 'earth', exported: true } } })).toThrow(SceneRecipeError)
    })

    it('scars a white dwarf only under debris that is worn', () => {
        const model = modelOf('deadStar')
        const dead = { ...SEEDED_DEAD, kind: 'whiteDwarf' } as const
        const cover = (...rings: RingSpec[]): number => model.rest(4, model.choiceOf({ ...DEFAULT_KNOBS, dead, rings })).standing.cover
        const [ring, disk] = [standingRing(), standingDisk('deadStar', 4, [], dead)]
        for (const style of ['rubble', 'broken', 'dust'] as const) expect([cover({ ...ring, style }) > 0, cover({ ...ring, style, on: false })], style).toEqual([true, 0])
        for (const look of DISK_LOOK_IDS) expect(cover(withDiskKnobs(disk, {}, look)) > 0, look).toBe(look !== 'gas')
        for (const style of ['classic', 'bands', 'braid', 'ice'] as const) expect(cover({ ...ring, style }), style).toBe(0)
    })

    it('keeps every ring slider position exactly, the smallest nonzero ones included', () => {
        // One link per position carries every slider, to stay under Vitest's time limit
        for (let position = -1000; position <= 1000; position += 1) {
            const set = Object.fromEntries(CURVED_KEYS.map((key) => [key, CURVES[key].read(key === 'speed' ? position : Math.abs(position))]))
            const source = draft('legacyRingedGasGiant', 1, { knobs: { ...DEFAULT_KNOBS, rings: [{ ...standingRing(), ...set }] } })
            expect(decodeShare(encodeShare(source)).recipe.knobs?.rings?.[0]).toMatchObject(set)
            expect(validateSceneRecipe(source.recipe).knobs?.rings?.[0]).toMatchObject(set)
        }
    })

    it('rolls ring sets by host: every style, giants often and in nested sets, other worlds about 1 in 8, and legacy types never', () => {
        const sets = (type: PlanetTypeId) => Array.from({ length: 1200 }, (_, seed) => seededRings(type, seed, defaultColors(type, seed).map(hex)))
        const share = (rolled: readonly (readonly unknown[])[], count: number) => rolled.filter(({ length }) => length === count).length / rolled.length
        const giants = sets('gasGiant1')
        expect(share(giants, 0)).toBeCloseTo(0.45, 1)
        expect(share(giants, 2) / (1 - share(giants, 0))).toBeCloseTo(0.25, 1)
        expect(share(giants, 3)).toBeGreaterThan(0.02)
        expect(new Set(giants.flat().map(({ style }) => style)).size).toBe(RING_STYLES.length - 1)
        const host = { radius: HOST_RADIUS, pixels: SEEDED_FIT.pixels }
        for (const rings of giants) {
            expect(ringsFit(rings, SEEDED_FIT.pixels, SEEDED_FIT.cells)).toBe(true)
            rings.slice(1).forEach((ring, index) => { expect(HOST_RADIUS + ring.distance).toBeGreaterThan(outerEdge(rings[index]!, host)) })
        }
        for (const type of ['iceWorld', 'lavaWorld', 'islands'] as const) {
            const rolled = sets(type)
            expect(share(rolled, 1)).toBeCloseTo(1 / 8, 1)
            expect(share(rolled, 0) + share(rolled, 1)).toBe(1)
            rolled.forEach((rings, seed) => { if (rings.length) roundTrip(defaultWorld(type, seed)) })
        }
        for (const type of ['legacyGasGiant', 'legacyRingedGasGiant', 'asteroid', 'pulsar'] as const) expect(share(sets(type), 0)).toBe(1)
    })

    it('keeps every setting of a Disk on a star and on a planet, and refuses a second one', () => {
        for (const type of ['star', 'islands'] as const) {
            const disk = standingDisk(type, 5, defaultColors(type, 5).map(hex))
            const wearing = (...rings: RingSpec[]): SharedWorld => type === 'star' ? starWorld(5, { ...SEEDED_STAR, corona: 'Wind' }, {}, { rings })
                : world(type, 5, { knobs: { ...DEFAULT_KNOBS, rings } })
            for (const id of DISK_KNOB_IDS) {
                const { range: [low, high, step] } = DISK_KNOBS[id]
                for (let at = low; at <= high + step / 2; at += Math.max(step, (high - low) / 60)) {
                    const ring = withDiskKnobs(disk, { [id]: snap(at, [low, high, step]) })
                    roundTrip(wearing(ring))
                    expect(validateSceneRecipe(wearing(ring).recipe).knobs!.rings).toEqual([ring])
                }
            }
            for (const look of DISK_LOOK_IDS) roundTrip(wearing(standingRing(), withDiskKnobs(disk, {}, look)))
            expect(() => encodeShare(wearing(disk, disk))).toThrow(RangeError)
            expect(() => validateSceneRecipe(wearing(disk, disk).recipe)).toThrow(SceneRecipeError)
            expect(() => encodeShare(wearing(withDiskKnobs(disk, { arms: 7 })))).toThrow(RangeError)
            expect(() => encodeShare(wearing({ ...disk, disk: { ...disk.disk, look: null as never } }))).toThrow(RangeError)
        }
    })

    it('rejects an old link version', () => {
        expect(() => decodeShare('JSmau')).toThrow(ShareLinkError)
    })

    it('round trips three mixed rings in order', () => {
        const ring = standingRing()
        const rings = [
            ring,
            { ...ring, style: 'broken', on: false, shape: 0.85, speed: -0.2 },
            { ...ring, style: 'ice', roll: 63, pitch: -20, shadow: false },
        ] as const
        roundTrip(world('islands', 12, { knobs: { ...DEFAULT_KNOBS, rings } }))
        expect(() => encodeShare(world('islands', 12, { knobs: { ...DEFAULT_KNOBS, rings: [...rings, ring] } }))).toThrow(RangeError)
    })

    it('reopens a framed pulsar at the zoom it was shared with, after its knobs round', () => {
        // 0.732 frames the pulsar in 234 px, where 1× is automatic; the link's 0.73 gives 232 px, where 2× would be.
        const knobs = { ...DEFAULT_KNOBS, pulsar: { ...DEFAULT_PULSAR, star: 0.12, beamLength: 0.732 } }
        const canvas = { width: 464, height: 464 }
        const source = draft('pulsar', 7, { canvas, knobs, export: { ...draft('pulsar', 7).recipe.export, scale: 1 } }, {}, { framed: true })
        expect(decodeShare(encodeShare(source)).recipe.export.scale).toBe(1)
    })

    it('keeps a fractional pulsar spin to the hundredth of a Hz', () => {
        const source = world('pulsar', 42, { knobs: { ...DEFAULT_KNOBS, pulsar: { ...DEFAULT_PULSAR, spin: 716.37 } } })
        expect(decodeShare(encodeShare(source)).recipe.knobs?.pulsar?.spin).toBe(716.37)
    })

    it('keeps a picked zoom that matches the automatic one, and spends nothing on an automatic zoom', () => {
        const big = { canvas: { width: 3840, height: 2160 } }
        const automatic = world('islands', 7, big, {}, { framed: true })
        const at = automatic.recipe.export.scale
        const picked = world('islands', 7, { ...big, export: { ...automatic.recipe.export, scale: at, zoomPicked: true } }, {}, { framed: true })
        expect(automatic.recipe.export.zoomPicked).toBeUndefined()
        expect(bits(roundTrip(picked))).toBeGreaterThan(bits(roundTrip(automatic)))
        expect(decodeShare(encodeShare(picked)).recipe.export).toMatchObject({ scale: at, zoomPicked: true })
        const regrown = decodeShare(encodeShare({ ...automatic, recipe: { ...automatic.recipe, pixels: 400, export: { ...automatic.recipe.export, scale: openingZoom('islands', 400, big.canvas, undefined, 1) } } }))
        expect(regrown.recipe.export.scale).toBe(openingZoom('islands', 400, big.canvas, undefined, 1))
    })

    it('carries every field at its limits on every type', () => {
        for (const type of SHARE_TYPES) {
            for (const seed of [0, 1, 999_999, 0xffffe, 0xfffff, 0x100000, Number.MAX_SAFE_INTEGER]) roundTrip(world(type, seed))
            const check = (edits: Partial<SceneRecipeV3> = {}, body: Partial<SceneRecipeV3['body']> = {}, rest: Rest = {}) =>
                roundTrip(world(type, 42, edits, body, rest))
            for (const pixels of [12, 32, 2047, 2048]) check({ pixels })
            for (const rotation of [1, 360]) check({}, { rotation })
            for (const speed of [-2, -0.05, 0, 2]) check({}, {}, { speed })
            for (const phase of [0.0001, 1, 1.0001, 999.9999]) check({}, { phase }, { speed: 0 })
            for (const ditherMode of DITHER_MODES) if (ditherMode !== 'off' && ditherMode !== DEFAULT_DITHER) check({ ditherMode })
            check({ dither: false })
            for (const framed of [false, true]) check({}, {}, { framed, fringes: false })
            for (const liveDither of DITHER_MODES) check({ dither: false }, {}, { framed: true, liveDither, liveFringes: false })
            for (const livePhase of [0.0001, 37.25, 999.9999]) check({}, { phase: 0.4 }, { framed: true, speed: 0, livePhase })
            check({ palette: [custom(defaultColors(type, 42).length)] })
            const names = layerNames(type)
            for (let hidden = 1; hidden < 2 ** names.length; hidden += 1) check({ layers: names.map((id, index) => ({ id, visible: !(hidden & 1 << index) })) })

            const { ring, scale, detail } = abilitiesOf(type)
            const usable: (keyof typeof KNOB_LIMITS)[] = [
                ...(scale ? ['scale' as const] : []), ...(detail ? ['detail' as const] : []), ...(seededCover(type, 42) === null ? [] : ['cover' as const]),
                ...(ring ? ['ringRoll', 'ringPitch'] as const : []), 'pivot',
            ]
            for (const key of usable) for (const value of KNOB_LIMITS[key]) if (value !== DEFAULT_KNOBS[key]) check({ knobs: { ...DEFAULT_KNOBS, [key]: value } })
            const [lowTip, highTip] = tipLimits(type)
            for (const tip of [lowTip, highTip, 7]) if (tip !== 0 && tip >= lowTip && tip <= highTip) check({ knobs: { ...DEFAULT_KNOBS, tip } })
            if (canHaveAtmosphere(type)) {
                check({ knobs: { ...DEFAULT_KNOBS, atmosphere: !defaultAtmosphere(type) } })
                roundTrip(defaultWorld(type, 42))
            } else {
                expect(decodeShare(encodeShare(world(type, 42, { knobs: { ...DEFAULT_KNOBS, atmosphere: true } }))).recipe.knobs).toBeUndefined()
            }
            if (type === 'blackHole') {
                const { HOLE_PRESETS, HOLE_RANGES, holeOf, trueGas } = holeCode()
                expect(encodeShare(defaultWorld(type, 42)).length).toBeLessThan(10)
                const hole = (edits: Partial<HoleKnobs>) => check({ knobs: { ...DEFAULT_KNOBS, hole: { ...holeOf(43, undefined), ...edits } } })
                for (const preset of HOLE_PRESETS) hole(preset.hole)
                for (const [key, [low, high]] of Object.entries(HOLE_RANGES)) for (const value of [low, high]) hole({ [key]: value })
                for (const look of [null, 'swirl'] as const) hole({ look })
                const { jetsOn, bend } = holeOf(43, undefined)
                for (const edits of [{ jetsOn: !jetsOn }, { bend: !bend }]) hole(edits)
                const glowing = { ...DEFAULT_KNOBS, hole: { ...holeOf(43, undefined), kelvin: 9500 } }
                const colors = [...trueGas(9500), ...defaultColors(type, 42).slice(6).map(hex)]
                check({ knobs: glowing, palette: [colors] })
                for (const style of RING_STYLES) {
                    const ringed = { knobs: { ...DEFAULT_KNOBS, rings: [{ ...standingRing(), style }] } }
                    if (style !== 'disk') check(ringed)
                    else expect(() => decodeShare(encodeShare(world(type, 42, ringed)))).toThrow()
                }
            }
            if (type === 'pulsar') {
                const pulsar = (edits: Partial<PulsarKnobs>) => check({ knobs: { ...DEFAULT_KNOBS, pulsar: { ...DEFAULT_PULSAR, ...edits } } })
                for (const style of STYLE_IDS) if (style !== DEFAULT_PULSAR.style) pulsar({ style })
                for (const beams of BEAM_IDS) if (beams !== DEFAULT_PULSAR.beams) pulsar({ beams })
                for (const key of NUMBER_KNOBS) for (const value of RANGES[key].slice(0, 2)) if (value !== DEFAULT_PULSAR[key]) pulsar({ [key]: value })
                for (const name of LOOK_NAMES) if (!samePulsar(lookOf(name).knobs, DEFAULT_PULSAR)) pulsar(lookOf(name).knobs)
                pulsar({ spin: 716, star: 0.095, beamWidth: 17 })
            }

            if (standingLight(type)) {
                for (const value of [0, 1]) check({ look: { drama: value, tintStrength: value, highlight: value } })
                for (const reach of [-0.85, 0.85, 1.6384, -1000]) check({}, { light: [reach, 0] })
                const [dim, bright] = LIGHT_LIMITS.intensity
                const [none, steep] = LIGHT_LIMITS.falloff
                for (const lights of [
                    [],
                    [light([0, 0.85], { on: false })],
                    [light([0, 0], { intensity: dim, focus: LIGHT_LIMITS.focus[0] }), light([0, 0], { intensity: bright, focus: LIGHT_LIMITS.focus[1] })],
                    Array.from({ length: MAX_LIGHTS }, () => light([0.0001, -0.0001], { color: '#000000' })),
                    [light([0.2, 0], { falloff: none }), light([12.3456, -999.9999], { falloff: steep }), light([1000, 1.6383])],
                ]) check({}, { light: null, lights })
            }
        }
    })

    it('carries every backdrop and the export frame at its limits', () => {
        const check = (edits: Partial<SceneRecipeV3>, body: Partial<SceneRecipeV3['body']> = {}, framed = false) => roundTrip(world('terranWet', 42, edits, body, { framed }))
        for (const base of [{ kind: 'transparent' }, { kind: 'solid', color: '#000000' }, { kind: 'solid', color: '#ffffff' }, { kind: 'gradient', phase: 0 }, { kind: 'gradient', phase: 1 }] as const) {
            for (const stars of [
                null, starsFor(42), starsFor(Number.MAX_SAFE_INTEGER),
                { seed: 42, density: 0, brightness: 0, starScale: 0.25, specialStarMix: 0 },
                { seed: 42, density: 2, brightness: 2, starScale: 4, specialStarMix: 1 },
            ]) check({ backdrop: { base, stars } })
        }
        check({}, {}, true)
        for (const canvas of [{ width: 1, height: 1 }, { width: MAX_EXPORT_DIMENSION, height: MAX_EXPORT_PIXELS / MAX_EXPORT_DIMENSION }]) check({ canvas }, {}, true)
        for (const center of [[0, 1], [-3.25, 12.0001], [-1000, 1000]] as const) check({}, { center }, true)
        check({ export: { scale: 96, animationScale: 96, frameCount: 4096, columns: 4096, margin: 4096, startPhase: 1, endPhase: -0.5, direction: 'reverse', framesPerSecond: 100 } }, {}, true)
        check({ export: { scale: 2, frameCount: 1, columns: 1, margin: 1, startPhase: 0.0001, endPhase: 0, direction: 'ping-pong', framesPerSecond: 1 } }, {}, true)
    })

    it('carries a few hundred random worlds', () => {
        const { next } = createRng(20_26)
        const maybe = <T,>(value: () => T): T | undefined => next() < 0.4 ? value() : undefined
        const whole = (low: number, high: number): number => low + Math.floor(next() * (high - low + 1))
        const decimals = (low: number, high: number, perUnit: number): number => whole(low * perUnit, high * perUnit) / perUnit
        let longest = 0
        for (let index = 0; index < 400; index += 1) {
            const type = SHARE_TYPES[index % SHARE_TYPES.length]!
            const seed = whole(0, 999_999)
            const defaults = defaultColors(type, seed)
            const colors = maybe(() => next() < 0.5 ? randomPalettes(type, seed, whole(1, 64)).at(-1)! : defaults) ?? defaults
            const random = () => `#${whole(0, 0xffffff).toString(16).padStart(6, '0')}`
            const lights = standingLight(type) && maybe(() => Array.from({ length: whole(0, 3) }, () => light([decimals(-0.6, 0.6, 1e4), decimals(-0.6, 0.6, 1e4)], {
                ...maybe(() => ({ color: random() })), ...maybe(() => ({ intensity: decimals(0, 3, 100) })), ...maybe(() => ({ focus: whole(0, 100), on: next() < 0.5 })),
            })))
            const framed = next() < 0.3
            const source = world(type, seed, {
                ...maybe(() => ({ pixels: whole(12, 2048) })),
                palette: [colors.map((color) => next() < 0.1 ? random() : hex(color))],
                layers: layerNames(type).map((id) => ({ id, visible: next() < 0.8 })),
                ...maybe(() => ({ backdrop: { base: { kind: 'gradient' as const, phase: decimals(0, 1, 1e4) }, stars: { ...starsFor(whole(0, 999_999)), density: decimals(0, 2, 1e4) } } })),
                ...(framed && { canvas: { width: whole(1, 8000), height: whole(1, 8000) } }),
                ...maybe(() => ({ ditherMode: 'checker' as const })),
                ...(standingLight(type) && maybe(() => ({ look: { ...DEFAULT_LOOK, drama: decimals(0, 0.4, 100) } }))),
                ...(abilitiesOf(type).scale && maybe(() => ({ knobs: { ...DEFAULT_KNOBS, scale: decimals(0.33, 0.99, 100) } }))),
            }, { rotation: whole(0, 360) }, {
                speed: whole(-40, 40) / 20, framed, fringes: next() < 0.8, ...maybe(() => ({ liveFringes: next() < 0.5, liveDither: DITHER_MODES[whole(0, 3)]! })),
            })
            if (lights) source.recipe = { ...source.recipe, body: withLights(source.recipe.body, lights) }
            longest = Math.max(longest, roundTrip(source).length)
        }
        expect(longest).toBeLessThan(MAX_PAYLOAD / 2)
    })

    it('gives worlds that look the same one payload', () => {
        const plain = encodeShare(world('terranWet', 42))
        const same = (edits: Partial<SceneRecipeV3>, body: Partial<SceneRecipeV3['body']> = {}) => { expect(encodeShare(world('terranWet', 42, edits, body))).toBe(plain) }
        const standing = standingLight('terranWet')!
        same({ knobs: DEFAULT_KNOBS, look: DEFAULT_LOOK, ditherMode: DEFAULT_DITHER })
        same({ knobs: { ...DEFAULT_KNOBS, atmosphere: false } })
        same({ knobs: { ...DEFAULT_KNOBS, ringRoll: 90 } })
        same({ palette: [defaultColors('terranWet', 42).map((color) => hex(color).toUpperCase())] })
        same({}, { light: null, lights: [light([standing[0] / 1e4, standing[1] / 1e4], { color: '#FFFFFF' })] })
        same({}, { rotation: 0.4, center: [0.2, 0.2] })
        same({}, { phase: 0.4 })
        expect(encodeShare(world('terranWet', 42, {}, {}, { framed: true, livePhase: 0.4 }))).toBe(encodeShare(world('terranWet', 42, {}, {}, { framed: true })))
        expect(encodeShare(world('legacyStar', 42, { look: { drama: 0, tintStrength: 0, highlight: 0 } }, { light: [0, 0] }))).toBe(encodeShare(world('legacyStar', 42)))
    })

    it('keeps a cover pinned at the seeded one, and the paused phase of a speed that rounds to 0', () => {
        const pinned = world('islands', 42, { knobs: { ...DEFAULT_KNOBS, cover: seededCover('islands', 42)! / 100 } })
        expect(roundTrip(pinned)).not.toBe(encodeShare(world('islands', 42)))
        const slow = world('islands', 42, {}, { phase: 0.4 }, { framed: true, speed: 0.01, livePhase: 0.74 })
        expect(decodeShare(encodeShare(slow))).toMatchObject({ speed: 0, livePhase: 0.74 })
        expect(decodeShare(encodeShare(world('islands', 42, {}, { phase: 0.4 }, { speed: -0.01 }))).recipe.body.phase).toBe(0.4)
    })

    it('reads aberration from the toggle when live and from the effects when framed', () => {
        for (const fringes of [false, true]) {
            const plain = encodeShare(world('islands', 42, {}, {}, { fringes }))
            for (const effects of [[], aberration(false), aberration(true)]) expect(encodeShare(world('islands', 42, { effects }, {}, { fringes }))).toBe(plain)
        }
        const framed = (effects: SceneRecipeV3['effects']) => encodeShare(world('islands', 42, { effects }, {}, { framed: true }))
        expect(framed([])).toBe(framed(aberration(false)))
        expect(framed([])).not.toBe(framed(aberration(true)))
        expect(decodeShare(framed([])).recipe.effects).toEqual(aberration(false))
    })

    it('keeps the live look apart from the export look in a composer link', () => {
        const opened = decodeShare(roundTrip(world('islands', 42, { ditherMode: 'checker' }, {}, { framed: true, fringes: false, liveFringes: true, liveDither: 'off' })))
        expect(opened).toMatchObject({ framed: true, aberration: true, liveDither: 'off' })
        expect(ditherModeOf(opened.recipe)).toBe('checker')
        expect(opened.recipe.effects).toEqual(aberration(false))
    })

    it('has room for types past the fifteenth', () => {
        for (const [code, bits] of [[0, 4], [14, 4], [15, 12], [270, 12]] as const) {
            const writer = createWriter()
            typeField(writer, code)
            for (let bit = 0; bit < 30; bit += 1) writer.flag(false)
            const payload = writer.finish()
            expect(payload).toHaveLength(Math.ceil((bits + 31) / Math.log2(62)))
            const reader = createReader(payload)
            expect(typeField(reader, 0)).toBe(code)
        }
        const types = SHARE_TYPES as unknown as string[]
        const planets = PLANETS as unknown as Record<string, unknown>
        const shipped = types.length
        planets['madeUp'] = { ...PLANETS.iceWorld, name: 'Made Up' }
        try {
            while (types.length < 15) types.push(`unused${types.length}`)
            types.push('madeUp')
            const made = 'madeUp' as PlanetTypeId
            expect(roundTrip(defaultWorld(made, 149804))).toHaveLength(7)
            roundTrip(world(made, 149804, { pixels: 256, knobs: { ...DEFAULT_KNOBS, scale: 1.5 } }, { rotation: 23 }))
        } finally {
            types.length = shipped
            delete planets['madeUp']
        }
    })

    it('takes no number a recipe refuses, and refuses none a recipe takes', () => {
        const stars = (edits: object) => ({ backdrop: { base: { kind: 'transparent' as const }, stars: { ...starsFor(1), ...edits } } })
        const timing = (edits: object) => ({ export: { ...world('islands', 1).recipe.export, ...edits } })
        const places: [readonly [number, number], (value: number) => [Partial<SceneRecipeV3>, Partial<SceneRecipeV3['body']>]][] = [
            [SCENE_RANGES.decimal, (value) => [{}, { center: [value, 0.5] }]],
            [SCENE_RANGES.decimal, (value) => [{}, { phase: value }]],
            [SCENE_RANGES.decimal, (value) => [timing({ startPhase: value }), {}]],
            [SCENE_RANGES.decimal, (value) => [timing({ endPhase: value }), {}]],
            [SCENE_RANGES.lightPosition, (value) => [{}, { light: [0, value] }]],
            [SCENE_RANGES.gradientPhase, (value) => [{ backdrop: { base: { kind: 'gradient', phase: value }, stars: null } }, {}]],
            [SCENE_RANGES.density, (density) => [stars({ density }), {}]],
            [SCENE_RANGES.brightness, (brightness) => [stars({ brightness }), {}]],
            [SCENE_RANGES.starScale, (starScale) => [stars({ starScale }), {}]],
            [SCENE_RANGES.specialStarMix, (specialStarMix) => [stars({ specialStarMix }), {}]],
        ]
        for (const [[low, high], place] of places) {
            for (const value of [low, high]) roundTrip(world('islands', 1, ...place(value), { framed: true }))
            for (const value of [low - 0.001, high + 0.001]) {
                const outside = world('islands', 1, ...place(value), { framed: true })
                expect(() => encodeShare(outside)).toThrow(RangeError)
                expect(() => validateSceneRecipe(outside.recipe)).toThrow(SceneRecipeError)
            }
        }
    })

    it('refuses to write what no control can produce', () => {
        for (const source of [
            world('islands', -1), world('islands', 1.5), world('islands', 1, { pixels: 4096 }), world('islands', 1, {}, { rotation: NaN }),
            world('islands', 1, {}, { light: [1000.0001, 0] }), world('islands', 1, { palette: [['#fff']] }), world('islands', 1, { dither: true, ditherMode: 'noise' as never }),
            world('islands', 1, { effects: [{ id: 'bloom', version: 1, enabled: true, parameters: {} }] }),
            world('islands', 1, { canvas: { width: 32_768, height: 32_768 } }, {}, { framed: true }),
            world('islands', 1, { export: { ...world('islands', 1).recipe.export, scale: 5 as never, zoomPicked: true } }, {}, { framed: true }),
            // Each of these rounds back into range
            world('islands', 1, {}, { rotation: -0.4 }), world('islands', 1, {}, { rotation: 360.4 }), world('islands', 1, {}, {}, { speed: 2.01 }),
            world('islands', 1, { knobs: { ...DEFAULT_KNOBS, cover: -0.01 } }), world('islands', 1, { knobs: { ...DEFAULT_KNOBS, cover: -0.001 } }),
            world('islands', 1, { knobs: { ...DEFAULT_KNOBS, scale: 3.004 } }), world('asteroid', 1, { knobs: { ...DEFAULT_KNOBS, pivot: 360.4 } }), world('islands', 1, { knobs: { ...DEFAULT_KNOBS, tip: 61 } }),
            world('islands', 1, {}, { light: null, lights: [light([0, 0], { intensity: 3.001 })] }),
            world('islands', 1, {}, { light: null, lights: [light([0, 0], { falloff: 2.001 })] }), world('islands', 1, { look: { ...DEFAULT_LOOK, drama: -0.001 } }),
            world('islands', 1, { backdrop: { base: { kind: 'gradient', phase: 1.00001 }, stars: null } }),
            world('islands', 1, { backdrop: { base: { kind: 'transparent' }, stars: { ...starsFor(1), starScale: 0.24999 } } }),
        ]) expect(() => encodeShare(source)).toThrow(RangeError)
    })
})

describe('damaged payloads', () => {
    const built = (write: (writer: ReturnType<typeof createWriter>) => void): string => {
        const writer = createWriter()
        write(writer)
        return writer.finish()
    }
    const header = (writer: ReturnType<typeof createWriter>, version = 2, type = 0): void => {
        writer.range(version, 0, 7)
        writer.range(type, 0, 15)
        writer.range(149804, 0, 0xfffff)
    }
    const typical = encodeShare(world('lavaWorld', 149804, { pixels: 256, knobs: { ...DEFAULT_KNOBS, scale: 1.5 } }, { rotation: 23 }))

    it.each([
        ['nothing', ''], ['a space', 'abc de'], ['a hyphen', 'abc-de'], ['an emoji', 'abc😀'], ['percent codes', '%00%00'], ['one digit', '0'], ['zeros', '00000'],
        ['a leading zero', `0${typical}`], ['a repeated end', typical + typical],
        ['another version', built((writer) => { header(writer, 1); writer.flag(false) })],
        ['another type', built((writer) => { header(writer, 2, 15); writer.flag(false) })],
        ['no end', built((writer) => { header(writer) })],
        ['an extra bit', built((writer) => { header(writer); writer.flag(false); writer.flag(false) })],
        ['an unknown group', built((writer) => { header(writer); for (let bit = 0; bit < 60; bit += 1) writer.flag(true) })],
        ['empty groups', built((writer) => { header(writer); writer.flag(true); for (let bit = 0; bit < 9; bit += 1) writer.flag(false) })],
        ['a default written out', built((writer) => {
            header(writer); writer.flag(true); for (let bit = 0; bit < 8; bit += 1) writer.flag(bit === 1)
            writer.flag(false); writer.range(defaultWorld('islands', 149804).recipe.body.rotation, 0, 360)
        })],
        ['a tilt past its end', built((writer) => {
            header(writer); writer.flag(true); for (let bit = 0; bit < 8; bit += 1) writer.flag(bit === 1)
            writer.flag(false); writer.range(400, 0, 511)
        })],
        ['an unknown star preset', built((writer) => { header(writer, 2, 12); writer.flag(true); writer.flag(true); writer.range(63, 0, 63); for (let bit = 0; bit < 15; bit += 1) writer.flag(false) })],
        ['a star header with nothing in it', built((writer) => { header(writer, 2, 12); writer.flag(true); for (let bit = 0; bit < 16; bit += 1) writer.flag(false) })],
        ['a huge payload', 'z'.repeat(5_000_000)], ['the longest payload', 'z'.repeat(MAX_PAYLOAD)],
    ])('refuses %s', (_name, payload) => {
        const started = performance.now()
        expect(() => decodeShare(payload)).toThrow(ShareLinkError)
        expect(performance.now() - started).toBeLessThan(250)
    })

    it('opens anything it accepts as exactly that payload, and almost never accepts a cut link', () => {
        const { next } = createRng(7)
        const survives = (payload: string): boolean => {
            try {
                expect(encodeShare(decodeShare(payload))).toBe(payload)
                return true
            } catch (error) {
                expect(error).toBeInstanceOf(ShareLinkError)
                return false
            }
        }
        let cut = 0
        let kept = 0
        for (let index = 0; index < 300; index += 1) {
            const seed = Math.floor(next() * 1_000_000)
            const payload = encodeShare(world('lavaWorld', seed, { pixels: 256, knobs: { ...DEFAULT_KNOBS, scale: 1.5 } }, { rotation: 23 }))
            for (let length = 1; length < payload.length; length += 1) {
                cut += 1
                if (survives(payload.slice(0, length))) kept += 1
            }
        }
        expect(kept / cut).toBeLessThan(0.02)
        const star = encodeShare(starWorld(999_999, MOVED_STAR))
        for (let index = 0; index < 2000; index += 1) {
            const at = Math.floor(next() * star.length)
            survives(star.slice(0, at) + Math.floor(next() * 10) + star.slice(at + 1))
        }
    })
})

describe('share addresses', () => {
    it('writes and reads both kinds', () => {
        expect(worldLink('4k8Tz')).toBe('https://pixelplanetsplus.app/#4k8Tz')
        expect(codeLink('7K9PM', 'http://localhost:5173/index.html?backend=webgl#x')).toBe('http://localhost:5173/?7K9PM')
        const read = (address: string) => readShareLink(new URL(address, 'https://pixelplanetsplus.app'))
        expect(read('/#4k8Tz')).toEqual({ kind: 'world', payload: '4k8Tz' })
        for (const address of ['/?7k9pm', '/?7k9pm=', '/?7k9pm&fbclid=abc', '/?backend=webgl&7k9pm', '/?%377k9pm', '/?%E0%A4&7k9pm']) {
            expect(read(address)).toEqual({ kind: 'code', codes: [address.includes('%37') ? '77K9PM' : '7K9PM'] })
        }
        expect(read('/?%42ALLS&utm_source=chat')).toEqual({ kind: 'code', codes: ['BALLS'] })
        expect(read('/?%2542ALLS')).toBeNull()
        expect(read('/?debug&BALLS')).toEqual({ kind: 'code', codes: ['DEBUG', 'BALLS'] })
        expect(read('/?DEBUG&debug&DEBUG=&7k9pm&WORDS&WORDY')).toEqual({ kind: 'code', codes: ['DEBUG', '7K9PM', 'WORDS'] })
        expect(read(`/?7k9pm&${'x=1&'.repeat(1_000_000)}BALLS`)).toEqual({ kind: 'code', codes: ['7K9PM'] })
        expect(read(`/?${'x'.repeat(1019)}&BALLS`)).toBeNull()
        for (const address of ['/', '/#', '/?', '/?backend=webgl', '/?dev&x=1']) expect(read(address)).toBeNull()
    })
})
