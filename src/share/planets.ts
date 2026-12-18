import { Color } from '../palette'
import { createPaletteController } from '../paletteSystem'
import { createRng, deriveSeed } from '../rng'
import { SEEDED_COVERS } from '../tsl/covers'
import { evaporitePalette } from '../tsl/planets/evaporitePalette'
import { seededColors } from '../tsl/pulsar/spec'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../tsl/values'

/* What a link needs to know about each type without loading three.js. planets.test.ts holds it to the real planets. */

// Links store a type by its place here: add new ones at the end and never reorder.
export const SHARE_TYPES = [
    'islands', 'terranWet', 'terranDry', 'noAtmosphere', 'gasGiant1', 'gasGiant2', 'iceWorld', 'lavaWorld',
    'asteroid', 'legacyAsteroid', 'blackHole', 'galaxy', 'star', 'evaporite', 'pulsar',
] as const satisfies readonly PlanetTypeId[]

type EveryTypeListed = Exclude<PlanetTypeId, typeof SHARE_TYPES[number]> extends never ? true : never
true satisfies EveryTypeListed

const valuesOf = (type: PlanetTypeId): PlanetValues => PLANETS[type]
const packed = (color: Color): number => Number.parseInt(color.toHtml(), 16)
const layerColors = (type: PlanetTypeId): number[] => valuesOf(type).layers
    .flatMap(({ colors, darkColors = [] }) => [...colors, ...darkColors].map(([r, g, b]) => packed(new Color(r, g, b))))

const SELF_LIT: readonly PlanetTypeId[] = ['blackHole', 'galaxy', 'star', 'pulsar']

/* The Godot cover threshold each seed gives, as the type's forSeed works it out. */
const COVERS: Partial<Record<PlanetTypeId, (seed: number) => number>> = {
    ...Object.fromEntries(Object.entries({ terranWet: 2, islands: 3, gasGiant1: 2, evaporite: 22 } as const).map(([type, salt]) => {
        const [low, high] = valuesOf(type as PlanetTypeId).layers.find(({ cloudCoverRange }) => cloudCoverRange)!.cloudCoverRange!
        return [type, (seed: number) => low + createRng(deriveSeed(seed, salt)).next() * (high - low)]
    })),
    iceWorld: () => PLANETS.iceWorld.layers[2].cloudCover,
    ...SEEDED_COVERS,
}

/* Types whose starting palette is more than their layers' colors, or follows the seed */
const COLORS: Partial<Record<PlanetTypeId, (seed: number) => number[]>> = {
    // Mirrors atmosphereLayer.ts
    islands: () => [...layerColors('islands'), 0xadd8e6, 0x007fff, 0x000080],
    // Mirrors starPalette in star.ts
    star: (seed) => seed % 2 === 0 ? [0xffffe4, 0xf5ffe8, 0xffd832, 0xff823b, 0x7c191a, 0xffd832, 0xf5ffe8] : layerColors('star'),
    evaporite: (seed) => evaporitePalette(seed).map(packed),
    pulsar: (seed) => seededColors(seed).map((hex) => Number.parseInt(hex.slice(1), 16)),
}

export const layerNames = (type: PlanetTypeId): string[] => valuesOf(type).layers.map(({ node }) => node)

export const abilitiesOf = (type: PlanetTypeId) => {
    const { solid = false, layers } = valuesOf(type)
    return {
        solid,
        ring: type === 'gasGiant2',
        scale: solid || layers.some(({ size }) => size !== undefined),
        detail: solid || layers.some(({ octaves }) => octaves !== undefined),
    }
}

/* In ten-thousandths of a planet width from the center; null on self-lit types. */
export const standingLight = (type: PlanetTypeId): readonly [number, number] | null => {
    if (SELF_LIT.includes(type)) return null
    const [x, y] = valuesOf(type).layers[0]!.lightOrigin ?? [0.5, 0.5]
    return [Math.round((x - 0.5) * 1e4), Math.round((y - 0.5) * 1e4)]
}

/* The cover the seed gives, in hundredths; null on types without a Cover knob. */
export const seededCover = (type: PlanetTypeId, seed: number): number | null => {
    const threshold = COVERS[type]?.(seed)
    return threshold === undefined ? null : Math.round((1 - threshold) * 100)
}

/* 24-bit colors in palette slot order */
export const defaultColors = (type: PlanetTypeId, seed: number): number[] => COLORS[type]?.(seed) ?? layerColors(type)

/* The palettes that 1 to `presses` clicks on Random Palette give a freshly seeded planet */
export const randomPalettes = (type: PlanetTypeId, seed: number, presses: number): number[][] => {
    const slots = defaultColors(type, seed).map((color) => Color.fromHex(color.toString(16).padStart(6, '0')))
    const palette = createPaletteController(valuesOf(type).name, seed, [slots.map((_, index) => ({
        read: () => slots[index]!,
        write: (color: Color) => { slots[index] = color },
    }))])
    return Array.from({ length: presses }, () => {
        palette.randomize()
        return palette.colors().map(packed)
    })
}

/* By link version, newest last. When an app default here changes, keep the old value in version 0 and add a version. */
export const FACTS = [
    { layerNames, abilitiesOf, standingLight, seededCover, defaultColors, randomPalettes },
] as const
