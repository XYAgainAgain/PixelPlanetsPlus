import { Color } from '../palette'
import { createPaletteController } from '../paletteSystem'
import { createRng, deriveSeed } from '../rng'
import { atmosphereColorsFor, canHaveAtmosphere } from '../tsl/atmosphereSpec'
import { holeCode } from '../tsl/blackHole/code'
import { SEEDED_COVERS } from '../tsl/covers'
import { evaporitePalette } from '../tsl/planets/evaporitePalette'
import { fungalPalette } from '../tsl/planets/fungalPalette'
import { seededColors, seededPulsar, type PulsarKnobs } from '../tsl/pulsar/spec'
import { seededGasColors, seededGiant, type GasKnobs } from '../tsl/planets/gasGiantSpec'
import { ridesEquator, seededRings } from '../tsl/ring/seeded'
import type { RingSpec } from '../tsl/ring/spec'
import { seededBody } from '../tsl/seededBody'
import { STAR_TYPES, type StarTypeId } from '../tsl/settings'
import { standingOf, type AnyChoice } from '../tsl/star/family'
import { PLANETS, isSelfLit, type PlanetTypeId, type PlanetValues } from '../tsl/values'

/* Type facts for links, without loading three.js; planets.test.ts holds them to the real planets */

// Links store a type by its place here: add new ones at the end and never reorder.
export const SHARE_TYPES = [
    'islands', 'terranWet', 'terranDry', 'noAtmosphere', 'gasGiant1', 'legacyRingedGasGiant', 'iceWorld', 'lavaWorld',
    'asteroid', 'legacyAsteroid', 'legacyBlackHole', 'galaxy', 'star', 'evaporite', 'pulsar', 'legacyGasGiant', 'legacyStar', 'deadStar', 'fungal', 'blackHole',
] as const satisfies readonly PlanetTypeId[]

type EveryTypeListed = Exclude<PlanetTypeId, typeof SHARE_TYPES[number]> extends never ? true : never
true satisfies EveryTypeListed

const valuesOf = (type: PlanetTypeId): PlanetValues => PLANETS[type]
const packed = (color: Color): number => Number.parseInt(color.toHtml(), 16)
const layerColors = (type: PlanetTypeId): number[] => valuesOf(type).layers
    .flatMap(({ colors, darkColors = [] }) => [...colors, ...darkColors].map(([r, g, b]) => packed(new Color(r, g, b))))

const starFacts = <T>(read: (type: StarTypeId, seed: number, choice?: AnyChoice) => T) => Object.fromEntries(STAR_TYPES
    .map((type) => [type, (seed: number, choice?: AnyChoice) => read(type, seed, choice)])) as Record<StarTypeId, (seed: number, choice?: AnyChoice) => T>

/* Godot cover thresholds, worked out as each type's forSeed does */
const COVERS: Partial<Record<PlanetTypeId, (seed: number, choice?: AnyChoice) => number>> = {
    ...Object.fromEntries(Object.entries({ terranWet: 2, islands: 3, legacyGasGiant: 2, evaporite: 22 } as const).map(([type, salt]) => {
        const [low, high] = valuesOf(type as PlanetTypeId).layers.find(({ cloudCoverRange }) => cloudCoverRange)!.cloudCoverRange!
        return [type, (seed: number) => low + createRng(deriveSeed(seed, salt)).next() * (high - low)]
    })),
    iceWorld: () => PLANETS.iceWorld.layers[2].cloudCover,
    ...starFacts((type, seed, choice) => 1 - standingOf(type, seed, choice).cover),
    ...SEEDED_COVERS,
}

const withAtmosphere = (type: PlanetTypeId, surface: readonly number[]): number[] => [
    ...surface,
    ...atmosphereColorsFor(type, surface.map((color) => `#${color.toString(16).padStart(6, '0')}`))
        .map((color) => Number.parseInt(color.slice(1), 16)),
]

const COLORS: Partial<Record<PlanetTypeId, (seed: number, choice?: AnyChoice) => number[]>> = {
    islands: () => withAtmosphere('islands', layerColors('islands')),
    terranWet: () => withAtmosphere('terranWet', layerColors('terranWet')),
    terranDry: () => withAtmosphere('terranDry', layerColors('terranDry')),
    iceWorld: () => withAtmosphere('iceWorld', layerColors('iceWorld')),
    lavaWorld: () => withAtmosphere('lavaWorld', layerColors('lavaWorld')),
    legacyGasGiant: () => withAtmosphere('legacyGasGiant', layerColors('legacyGasGiant')),
    legacyRingedGasGiant: () => withAtmosphere('legacyRingedGasGiant', layerColors('legacyRingedGasGiant')),
    ...starFacts((type, seed, choice) => standingOf(type, seed, choice).colors.map((hex) => Number.parseInt(hex.slice(1), 16))),
    // Mirrors legacyStarPalette in legacyStar.ts
    legacyStar: (seed) => seed % 2 === 0 ? [0xffffe4, 0xf5ffe8, 0xffd832, 0xff823b, 0x7c191a, 0xffd832, 0xf5ffe8] : layerColors('legacyStar'),
    evaporite: (seed) => withAtmosphere('evaporite', evaporitePalette(seed).map(packed)),
    fungal: (seed) => withAtmosphere('fungal', fungalPalette(seed).map((hex) => Number.parseInt(hex.slice(1), 16))),
    blackHole: (seed) => holeCode().seededHole(seed).colors.map((hex) => Number.parseInt(hex.slice(1), 16)),
    pulsar: (seed) => seededColors(seed).map((hex) => Number.parseInt(hex.slice(1), 16)),
    gasGiant1: (seed) => withAtmosphere('gasGiant1', seededGasColors(seed).map((hex) => Number.parseInt(hex.slice(1), 16))),
}

export const layerNames = (type: PlanetTypeId): string[] => valuesOf(type).layers.map(({ node }) => node)

export const abilitiesOf = (type: PlanetTypeId) => {
    const { solid = false, layers } = valuesOf(type)
    return {
        solid,
        ring: type === 'legacyRingedGasGiant',
        scale: solid || layers.some(({ size }) => size !== undefined),
        detail: solid || layers.some(({ octaves }) => octaves !== undefined),
    }
}

/* Ten-thousandths of a planet width from the center; null on self-lit types */
export const standingLight = (type: PlanetTypeId): readonly [number, number] | null => {
    if (isSelfLit(type)) return null
    const [x, y] = valuesOf(type).layers[0]!.lightOrigin ?? [0.5, 0.5]
    return [Math.round((x - 0.5) * 1e4), Math.round((y - 0.5) * 1e4)]
}

/* Hundredths; null without a Cover knob */
export const seededCover = (type: PlanetTypeId, seed: number, choice?: AnyChoice): number | null => {
    const threshold = COVERS[type]?.(seed, choice)
    return threshold === undefined ? null : Math.round((1 - threshold) * 100)
}

/* 24-bit colors in palette slot order */
export const defaultColors = (type: PlanetTypeId, seed: number, choice?: AnyChoice): number[] => COLORS[type]?.(seed, choice) ?? layerColors(type)

/* The palettes that 1 to `presses` clicks on Random Palette give a freshly seeded planet */
export const randomPalettes = (type: PlanetTypeId, seed: number, presses: number, choice?: AnyChoice): number[][] => {
    const slots = defaultColors(type, seed, choice).map((color) => Color.fromHex(color.toString(16).padStart(6, '0')))
    const palette = createPaletteController(valuesOf(type).name, seed, [slots.map((_, index) => ({
        read: () => slots[index]!,
        write: (color: Color) => { slots[index] = color },
    }))])
    return Array.from({ length: presses }, () => {
        palette.randomize()
        return palette.colors().map(packed)
    })
}

const ringHost = (type: PlanetTypeId): boolean => valuesOf(type).ringHost === true
const hex = (colors: readonly number[]): string[] => colors.map((color) => `#${color.toString(16).padStart(6, '0')}`)
const seededTilt = (type: PlanetTypeId, seed: number, choice?: AnyChoice): number => seededBody(type, seed, false, choice).tilt
const standingRings = (type: PlanetTypeId, seed: number, choice?: AnyChoice): readonly RingSpec[] => seededRings(type, seed, hex(defaultColors(type, seed, choice)), choice)

export interface StartingKnobs {
    readonly scale: number
    readonly detail: number
    readonly tip: number
    readonly pivot: number
    readonly speed: number
    readonly atmosphere: boolean
    readonly gas: GasKnobs | null
    readonly pulsar: PulsarKnobs | null
}
const seededKnobs = (type: PlanetTypeId, seed: number, choice?: AnyChoice): StartingKnobs => {
    const { scale, detail, tip, pivot, speed, atmosphere } = seededBody(type, seed, ridesEquator(type, standingRings(type, seed, choice)), choice)
    return {
        scale, detail, tip, pivot, speed, atmosphere,
        gas: type === 'gasGiant1' ? seededGiant(seed).gas : null,
        pulsar: type === 'pulsar' ? seededPulsar(seed) : null,
    }
}

export const FACTS = {
    layerNames, abilitiesOf, standingLight, seededCover, defaultColors, randomPalettes, ringHost, atmosphereHost: canHaveAtmosphere,
    standingTilt: seededTilt, standingRings, startingKnobs: seededKnobs,
}
