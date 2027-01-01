import { Color, generateColorscheme } from './palette'
import { createRng } from './rng'
import { holeCode } from './tsl/blackHole/code'
import { atmosphereColorsFor } from './tsl/atmosphereSpec'
import { randomEvaporitePalette } from './tsl/planets/evaporitePalette'
import { fungalPalette } from './tsl/planets/fungalPalette'
import { randomScheme } from './tsl/pulsar/spec'
import { randomGasColors } from './tsl/planets/gasGiantSpec'
import { impossibleColors, seededScheme, type StarColors } from './tsl/star/palettes'
import type { PlanetTypeId } from './tsl/values'

export interface PaletteTarget {
    read: () => Color
    write: (color: Color) => void
}

export interface PaletteController {
    colors: () => Color[]
    setColors: (colors: readonly Color[]) => void
    randomize: () => void
    reset: () => void
    defaults: () => Color[]
    /* An unedited surface takes the new defaults at once */
    rebase: (defaults: readonly Color[]) => void
    setSeed: (seed: number) => void
}

type TargetGroups = readonly (readonly PaletteTarget[])[]

const range = (rng: () => number, low: number, high: number): number => low + rng() * (high - low)
const count = (rng: () => number, base: number, span: number): number => base + Math.floor(rng() * span)

const shifted = (color: Color, hue: number): Color => {
    color.h += hue
    return color
}

const terranFamily = (seedColors: Color[], landCount: number): Color[] => {
    const land = Array.from({ length: landCount }, (_, i) =>
        shifted(seedColors[0]!.darkened(i / landCount), 0.2 * (i / 4)))
    const secondary = Array.from({ length: 3 }, (_, i) =>
        shifted(seedColors[1]!.darkened(i / 3), 0.2 * (i / 3)))
    const clouds = Array.from({ length: 4 }, (_, i) =>
        shifted(seedColors[2]!.lightened((1 - i / 4) * 0.8), 0.2 * (i / 4)))
    return [...land, ...secondary, ...clouds]
}

const groundColors = (seedColors: Color[]): Color[] => Array.from({ length: 3 }, (_, i) =>
    seedColors[i]!.darkened(i / 3).lightened((1 - i / 3) * 0.2))

const ramp = (seedColors: Color[], divisor: number, lighten: number, darkenScale = 1): Color[] =>
    seedColors.map((color, i) => color.darkened((i / divisor) * darkenScale)
        .lightened((1 - i / seedColors.length) * lighten))

const withAtmosphere = (type: PlanetTypeId, surface: readonly Color[]): Color[] => [
    ...surface,
    ...atmosphereColorsFor(type, surface.map((color) => color.toHex())).map((hex) => Color.fromHex(hex)),
]

const generateForType = (type: string, rng: () => number, base: readonly Color[]): Color[] => {
    switch (type) {
        case 'Temperate World': {
            const generated = generateColorscheme(count(rng, 3, 2), range(rng, 0.7, 1), range(rng, 0.45, 0.55), rng)
            const land = Array.from({ length: 4 }, (_, i) => shifted(generated[0]!.darkened(i / 4), 0.2 * (i / 4)))
            const rivers = Array.from({ length: 2 }, (_, i) => shifted(generated[1]!.darkened(i / 2), 0.2 * (i / 2)))
            const clouds = Array.from({ length: 4 }, (_, i) => shifted(generated[2]!.lightened((1 - i / 4) * 0.8), 0.2 * (i / 4)))
            return withAtmosphere('terranWet', [...land, ...rivers, ...clouds])
        }
        case 'Desert World': {
            const generated = generateColorscheme(count(rng, 5, 3), range(rng, 0.3, 0.65), 1, rng)
            const land = generated.slice(0, 5).map((color, i) => color.darkened(i / 5).lightened((1 - i / 5) * 0.2))
            const dust = [land[0]!.lightened(0.55), land[0]!.lightened(0.25), land[2]!.lightened(0.1), land[3]!]
            return withAtmosphere('terranDry', [...land, ...dust])
        }
        case 'Archipelago World': {
            const generated = generateColorscheme(count(rng, 3, 2), range(rng, 0.7, 1), range(rng, 0.45, 0.55), rng)
            const land = Array.from({ length: 4 }, (_, i) => shifted(generated[0]!.darkened(i / 4), 0.2 * (i / 4)))
            const water = Array.from({ length: 3 }, (_, i) => shifted(generated[1]!.darkened(i / 5), 0.1 * (i / 2)))
            const clouds = Array.from({ length: 4 }, (_, i) => shifted(generated[2]!.lightened((1 - i / 4) * 0.8), 0.2 * (i / 4)))
            const atmosphere = Array.from({ length: 3 }, (_, i) =>
                generated[1]!.lightened((1 - i / 3) * 0.4).darkened(i / 4))
            return [...water, ...land, ...clouds, ...atmosphere]
        }
        case 'Barren': {
            const colors = groundColors(generateColorscheme(count(rng, 3, 2), range(rng, 0.3, 0.6), 0.7, rng))
            return [...colors, colors[1]!, colors[2]!]
        }
        case 'Gas Giant':
            return withAtmosphere('gasGiant1', [...randomGasColors(rng)].map((hex) => Color.fromHex(hex)))
        case 'Legacy Gas Giant': {
            const generated = generateColorscheme(count(rng, 8, 4), range(rng, 0.3, 0.8), 1, rng)
            const back = generated.slice(0, 4).map((color, i) => color.darkened(i / 6).darkened(0.7))
            const front = generated.slice(4, 8).map((color, i) => color.darkened(i / 4).lightened((1 - i / 4) * 0.5))
            return withAtmosphere('legacyGasGiant', [...back, ...front])
        }
        case 'Legacy Ringed Gas Giant': {
            const generated = generateColorscheme(count(rng, 6, 4), range(rng, 0.3, 0.55), 1.4, rng)
            const colors = generated.slice(0, 6).map((color, i) => color.darkened(i / 7).lightened((1 - i / 6) * 0.3))
            return withAtmosphere('legacyRingedGasGiant', [...colors, ...colors])
        }
        case 'Ice World': {
            const generated = generateColorscheme(count(rng, 3, 2), range(rng, 0.7, 1), range(rng, 0.45, 0.55), rng)
            return withAtmosphere('iceWorld', terranFamily(generated, 3))
        }
        case 'Lava World': {
            const generated = generateColorscheme(count(rng, 2, 3), range(rng, 0.6, 1), range(rng, 0.7, 0.8), rng)
            const land = Array.from({ length: 3 }, (_, i) => shifted(generated[0]!.darkened(i / 3), 0.2 * (i / 4)))
            const lava = Array.from({ length: 3 }, (_, i) => shifted(generated[1]!.darkened(i / 3), 0.2 * (i / 3)))
            return withAtmosphere('lavaWorld', [...land, land[1]!, land[2]!, ...lava])
        }
        case 'Evaporite World':
            return withAtmosphere('evaporite', randomEvaporitePalette(rng))
        case 'Fungal World':
            return withAtmosphere('fungal', fungalPalette(Math.floor(rng() * 2 ** 32)).map(Color.fromHex))
        case 'Pulsar':
            return randomScheme(rng).map((hex) => Color.fromHex(hex))
        case 'Asteroid':
        case 'Legacy Asteroid':
            return groundColors(generateColorscheme(count(rng, 3, 2), range(rng, 0.3, 0.6), 0.7, rng))
        case 'Black Hole':
            return holeCode().randomHoleColors(rng).map((hex) => Color.fromHex(hex))
        case 'Legacy Black Hole': {
            const generated = generateColorscheme(count(rng, 5, 2), range(rng, 0.3, 0.5), 2, rng)
            const colors = generated.slice(0, 5).map((color, i) =>
                color.darkened((i / 5) * 0.7).lightened((1 - i / 5) * 0.9))
            return [Color.fromHex('#272736'), colors[0]!, colors[3]!, ...colors]
        }
        case 'Galaxy': {
            const generated = generateColorscheme(6, range(rng, 0.5, 0.8), 1.4, rng)
            return ramp(generated, 7, 0.6)
        }
        // Keeps the lightness of each of the star's steps, so a brown dwarf stays dark
        case 'Star':
        case 'Dead Star': {
            const wild = impossibleColors(base.slice(0, 12).map((color) => color.toHex()) as unknown as StarColors, seededScheme(Math.floor(rng() * 2 ** 32)))
            // Mirrors deadColors in tsl/deadStar/palettes.ts
            return [...wild, ...base.slice(12).map((_, i) => wild[11 - i]!)].map((hex) => Color.fromHex(hex))
        }
        case 'Legacy Star': {
            const generated = generateColorscheme(4, range(rng, 0.2, 0.4), 2, rng)
            const colors = ramp(generated, 4 / 0.9, 0.8)
            colors[0] = colors[0]!.lightened(0.8)
            return [colors[0]!, ...colors, colors[1]!, colors[0]!]
        }
        default:
            throw new Error(`missing palette recipe for ${type}`)
    }
}

/* `forSeed` is for types whose seed picks the colors. An edited rim survives a reseed. */
export const createPaletteController = (
    type: string, initialSeed: number, groups: TargetGroups, forSeed?: (seed: number) => Color[], surfaceCount?: number,
): PaletteController => {
    const targets = groups.flat()
    let originals: readonly Color[] = forSeed?.(initialSeed) ?? targets.map((target) => target.read())
    let seed = initialSeed
    let rng = createRng(seed).next

    const colors = (): Color[] => targets.map((target) => target.read())
    // Links and exports carry 8-bit hex without alpha, so writes snap to that and keep the slot's alpha.
    const setColors = (next: readonly Color[]): void => {
        targets.forEach((target, index) => {
            const { r, g, b } = Color.fromHex((next[index] ?? Color.fromHex('#000000')).toHex())
            target.write(new Color(r, g, b, originals[index]!.a))
        })
    }
    setColors(originals)
    const rebase = (next: readonly Color[]): void => {
        const current = colors()
        const split = surfaceCount ?? current.length
        const same = (from: number, to: number): boolean =>
            current.slice(from, to).every((color, index) => color.toHex() === originals[from + index]!.toHex())
        const surfaceUntouched = same(0, split)
        const rimUntouched = same(split, current.length)
        originals = next
        if (surfaceUntouched) {
            setColors([
                ...originals.slice(0, split),
                ...(rimUntouched ? originals.slice(split) : current.slice(split)),
            ])
        }
    }

    return {
        colors,
        setColors,
        randomize: () => {
            const randomized = generateForType(type, rng, originals)
            // Godot randomizes only six of Galaxy's seven colors.
            setColors(type === 'Galaxy' ? [...randomized, colors()[6]!] : randomized)
        },
        reset: () => { setColors(originals) },
        defaults: () => originals.map((color) => Color.fromHex(color.toHex())),
        rebase,
        setSeed: (nextSeed) => {
            if (forSeed) rebase(forSeed(nextSeed))
            seed = nextSeed
            rng = createRng(seed).next
        },
    }
}
