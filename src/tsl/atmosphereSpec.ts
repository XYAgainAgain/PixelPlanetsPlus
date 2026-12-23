/* Free of three.js, so the link codec and layout can share it. */
import { createRng, deriveSeed } from '../rng'
import { toHex, toLab, toLch, type Lch } from './oklch'
import type { PlanetKnobs } from './settings'
import type { PlanetTypeId } from './values'

export type AtmosphereSwatches = readonly [string, string, string]

/* Presence probability per eligible type; absent types have no atmosphere. */
export const ATMOSPHERE_ODDS: Readonly<Partial<Record<PlanetTypeId, number>>> = {
    islands: 1,
    terranWet: 0.7,
    iceWorld: 0.5,
    terranDry: 0.4,
    lavaWorld: 0.4,
    evaporite: 0.4,
    gasGiant1: 0.3,
    legacyGasGiant: 0.3,
    legacyRingedGasGiant: 0.3,
}

// Quad units the rim reaches past the 0.5-radius body on each side
export const ATMOSPHERE_OVERHANG = 0.02
export const ATMOSPHERE_ALPHAS = [0.25, 0.35, 0.45] as const
export const ISLANDS_ATMOSPHERE_COLORS: AtmosphereSwatches = ['#add8e6', '#007fff', '#000080']

// Matches each eligible type's surface light borders
export const ATMOSPHERE_BORDERS: Readonly<Partial<Record<PlanetTypeId, readonly [number, number]>>> = {
    islands: [0.4, 0.6],
    terranWet: [0.287, 0.476],
    terranDry: [0.362, 0.525],
    iceWorld: [0.48, 0.632],
    lavaWorld: [0.4, 0.6],
    evaporite: [0.42, 0.62],
    gasGiant1: [0.44, 0.68],
    legacyGasGiant: [0.439, 0.746],
    legacyRingedGasGiant: [0.52, 0.62],
}

export const canHaveAtmosphere = (type: PlanetTypeId): boolean => ATMOSPHERE_ODDS[type] !== undefined

/* Standing presence when a recipe omits knobs.atmosphere: on for Archipelago World, off elsewhere. */
export const defaultAtmosphere = (type: PlanetTypeId): boolean => type === 'islands'

export const atmosphereActive = (type: PlanetTypeId, knobs?: Pick<PlanetKnobs, 'atmosphere'>): boolean =>
    canHaveAtmosphere(type) && (knobs?.atmosphere ?? defaultAtmosphere(type))

export const seededAtmosphere = (type: PlanetTypeId, seed: number): boolean => {
    const odds = ATMOSPHERE_ODDS[type]
    if (odds === undefined || odds <= 0) return false
    if (odds >= 1) return true
    return createRng(deriveSeed(seed, 92)).next() < odds
}

const ISLANDS_SURFACE = [
    '#92e8c0', '#4fa4b8', '#2c354d',
    '#c8d45d', '#63ab3f', '#2f5753', '#283540',
    '#dfe0e8', '#a3a7c2', '#686f99', '#404973',
].join()

const RADIAN = Math.PI / 180
const DEEP_HUE = 285
const COOLING = [0, 0.08, 0.22] as const

// Palette slot → rough share of the sunlit limb, counted on each type's rendered planet
const SUNLIT_LIMB: Readonly<Partial<Record<PlanetTypeId, readonly (readonly [number, number])[]>>> = {
    islands: [[1, 4], [7, 2], [3, 2], [8, 2]],
    terranWet: [[4, 5], [6, 3], [0, 2]],
    terranDry: [[1, 6], [0, 3], [2, 1]],
    iceWorld: [[0, 5], [1, 2], [6, 2], [3, 1]],
    lavaWorld: [[5, 5], [0, 3], [6, 1], [1, 1]],
    evaporite: [[0, 6], [3, 1], [10, 1], [11, 1], [12, 1]],
    gasGiant1: [[0, 5], [3, 2], [1, 1], [4, 1], [5, 1]],
    legacyGasGiant: [[4, 5], [0, 2], [6, 2], [5, 1]],
    legacyRingedGasGiant: [[0, 5], [1, 2], [5, 2], [4, 1]],
}
// Lightness counts less on the disc: a darker shade of the surface reads as shading, not haze
const SHADE_WEIGHT = 0.3
/* Least contrast per rim color, in rimContrast's units: OKLab distance × alpha, with lightness discounted on the disc. */
export const RIM_FLOORS = [0.019, 0.047, 0.125] as const
// Where a color well under its floor stops moving
const RIM_TARGETS = [0.024, 0.066, 0.15] as const
// Lightness and chroma per step; the pale glow must darken to have room for chroma
const STEPS = [[-0.003, 0.003], [-0.004, 0.004], [0.01, 0.002]] as const
const MOST_CHROMA = [0.13, 0.2, 0.18] as const
const MOST_STEPS = 30
// Chroma where a near-grey rim starts to gain color, and where it gains it at full pace
const GREY = [0.01, 0.02] as const
// Miss, as a share of the floor, that earns the full target, so a color barely under it barely moves
const FULL_MISS = 0.15
/* Hues a rim may turn to, best first. Warm worlds go through red, since the short way from yellow is green. */
const turnsFrom = (hue: number): readonly number[] =>
    hue < 112 ? [-105] : hue < DEEP_HUE ? [310, 190] : hue < 340 ? [255, 360] : [255]

/* How far each rim color stands out: the glow and core from the sunlit surface, the fringe from black space. */
export const rimContrast = (type: PlanetTypeId, surfacePalette: readonly string[]): ((index: number, color: string) => number) => {
    const slots = SUNLIT_LIMB[type]?.filter(([slot]) => slot < surfacePalette.length) ?? []
    const limb = slots.map(([slot, share]) => [toLab(surfacePalette[slot]!), share] as const)
    const total = limb.reduce((sum, [, share]) => sum + share, 0)
    return (index, color) => {
        const [light, a, b] = toLab(color)
        const distance = index === 2 ? Math.hypot(light, a, b) : limb.reduce((sum, [under, share]) =>
            sum + share * Math.hypot((light - under[0]) * SHADE_WEIGHT, a - under[1], b - under[2]), 0) / total
        return distance * ATMOSPHERE_ALPHAS[index]!
    }
}

const standOut = (
    start: Lch, index: number, turns: readonly number[], contrast: (index: number, color: string) => number,
): string => {
    let best = toHex(start)
    let most = contrast(index, best)
    const floor = RIM_FLOORS[index]!
    const target = floor + (RIM_TARGETS[index]! - floor) * Math.min(1, (1 - most / floor) / FULL_MISS)
    const [light, chroma, hue] = start
    const [lighten, richest] = STEPS[index]!
    const enrich = richest * Math.min(1, Math.max(0, (chroma - GREY[0]) / (GREY[1] - GREY[0])))
    for (const turn of turns) {
        if (most >= floor) break
        for (let step = 1; step <= MOST_STEPS && most < target; step += 1) {
            const color = toHex([
                light + lighten * step,
                Math.max(chroma, Math.min(MOST_CHROMA[index]!, chroma + enrich * step)),
                (hue + (turn - hue) * step / MOST_STEPS + 360) % 360,
            ])
            const reached = contrast(index, color)
            if (reached > most) [best, most] = [color, reached]
        }
    }
    return best
}

// The link codec asks for the same palette's rim many times in a row
let last: { key: string, colors: AtmosphereSwatches } | null = null

/* Three rim colors (inner glow, limb core, outer fringe) derived from the planet's surface palette. */
export const atmosphereColorsFor = (type: PlanetTypeId, surfacePalette: readonly string[]): AtmosphereSwatches => {
    if (surfacePalette.length === 0) return ISLANDS_ATMOSPHERE_COLORS
    if (type === 'islands' && surfacePalette.map((color) => color.toLowerCase()).join() === ISLANDS_SURFACE) {
        return ISLANDS_ATMOSPHERE_COLORS
    }
    const key = `${type} ${surfacePalette.join()}`
    if (last?.key === key) return last.colors
    const colors = surfacePalette.map(toLch)
    let sumX = 0
    let sumY = 0
    let totalChroma = 0
    for (const [, chroma, hue] of colors) {
        sumX += chroma * Math.cos(hue * RADIAN)
        sumY += chroma * Math.sin(hue * RADIAN)
        totalChroma += chroma
    }
    const vivid = [...colors].sort((a, b) => b[1] - a[1])
    const topHalf = vivid.slice(0, Math.max(1, Math.ceil(colors.length / 2)))
    const anchorChroma = Math.min(0.18, topHalf.reduce((sum, [, chroma]) => sum + chroma, 0) / topHalf.length)
    const hue = totalChroma > 0 && Math.hypot(sumX, sumY) > totalChroma * 0.05
        ? (Math.atan2(sumY, sumX) * 180 / Math.PI + 360) % 360
        : vivid[0]![2]
    const brightest = Math.max(...colors.map(([light]) => light))
    const top = Math.min(0.95, Math.max(0.76, brightest * 0.93))
    const lights = [top, top - 0.22, Math.max(0.22, top - 0.56)] as const
    const chromas = [anchorChroma * 0.55, Math.min(0.2, anchorChroma * 1.15), anchorChroma * 0.95] as const
    const contrast = rimContrast(type, surfacePalette)
    const turns = turnsFrom(hue)
    const rim = COOLING.map((share, index) => {
        const cooled = hue + (((DEEP_HUE - hue) % 360 + 540) % 360 - 180) * share
        return standOut([lights[index]!, chromas[index]!, cooled], index, turns, contrast)
    }) as unknown as AtmosphereSwatches
    last = { key, colors: rim }
    return rim
}
