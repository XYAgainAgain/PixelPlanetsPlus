import type { Eruption, Point, Site } from './growth.js'

/* Floats per knot */
export declare const KNOT: number
/* Star radii, in the frame that turns with the star */
export interface Rope {
    // x, y, z, half-width, and heat per knot. Every rope shares this array, so copy what you keep.
    readonly knots: Float32Array
    readonly count: number
    // Unit direction of its ground
    readonly root: Point
    readonly salt: number
    // Below 0.5 is a dark ribbon on the disc, 1 an eruption's bright plasma
    readonly glow: number
    // 0 is solid, 1 is nearly gone
    readonly tear: number
    // Lit even head-on, where a burst replaces the other arcs
    readonly steady?: boolean
    // Runs along the ground, as every ribbon does
    readonly low?: boolean
}
export type Emit = (rope: Rope) => void

export declare const drawRibbon: (site: Site, squash: number, emit: Emit) => void
/* 0–1: how far an eruption's crown has left the ground */
export declare const leapOf: (clock: number) => number
/* `clock` and `fade` are 0–1 */
export declare const drawEruption: (eruption: Eruption, clock: number, squash: number, emit: Emit, fade?: number) => void
