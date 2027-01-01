import type { Palette } from './kinds.js'

export declare const HUES: number
export declare const SHADES: number
type Color = number[]
/* A screen color whose brightest channel is 1 */
export declare const glowOf: (kelvin: number) => Color
/* Screen colors, 0–1. disk: HUES cold to hot for each of SHADES dark to bright. jet: dark to bright. */
export declare const paletteOf: (palette: Palette) => { disk: Color[], jet: Color[], ring: Color }
/* Screen colors; black for an empty list */
export declare const rampOf: (hexes: readonly string[], count: number) => Color[]
