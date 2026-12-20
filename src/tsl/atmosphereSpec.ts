/* Free of three.js, so the link codec and layout can share it. */
import { createRng, deriveSeed } from '../rng'
import { toHex, toLch } from './oklch'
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

/* Three rim colors (inner glow, limb core, outer fringe) derived from the planet's surface palette. */
export const atmosphereColorsFor = (type: PlanetTypeId, surfacePalette: readonly string[]): AtmosphereSwatches => {
    if (surfacePalette.length === 0) return ISLANDS_ATMOSPHERE_COLORS
    if (type === 'islands' && surfacePalette.map((color) => color.toLowerCase()).join() === ISLANDS_SURFACE) {
        return ISLANDS_ATMOSPHERE_COLORS
    }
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
    return COOLING.map((share, index) => {
        const turned = hue + (((DEEP_HUE - hue) % 360 + 540) % 360 - 180) * share
        return toHex([lights[index]!, chromas[index]!, ((turned % 360) + 360) % 360])
    }) as unknown as AtmosphereSwatches
}
