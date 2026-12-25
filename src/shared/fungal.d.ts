import type { Node } from 'three/webgpu'

/* The most these slots can weigh */
export declare const SPLOTCH_SHARE: number
export declare const POOL_SHARE: number

export interface GroundKnobs {
    /* 0–1; Mommyship rolls 0.3–0.5 */
    warp: Node<'float'>
    /* Mommyship's slopeness */
    relief: Node<'float'>
    /* 0–1, with Mommyship at 0.5 */
    pool: Node<'float'>
}

export interface LineKnobs {
    /* Mommyship's crackScale; above 0 */
    veinScale: Node<'float'>
    /* 0–1, with Mommyship at 0.5 */
    veinSpread: Node<'float'>
    /* 0–1; thickens veins locally */
    feed?: Node<'float'>
}

export interface VeinKnobs extends LineKnobs {
    /* Bands per unit of ridge height */
    pulseRings: Node<'float'>
    /* Whole, or the loop breaks */
    pulseLaps: Node<'float'>
}

export type FungalKnobs = GroundKnobs & VeinKnobs

export interface FungalPlace {
    at: Node<'vec3'>
    salt: Node<'uint'>
    flow: Node<'vec4'>
    footprint: Node<'float'>
}

export interface FungalGround {
    /* 0–1 */
    height: Node<'float'>
    /* Grounds 1–3, splotch, and pool; they sum to 1 */
    slots: readonly [Node<'float'>, Node<'float'>, Node<'float'>, Node<'float'>, Node<'float'>]
    /* Only the easing's share of the gradient, which Mommyship lights from */
    slope: Node<'vec3'>
}

export interface FungalVeins {
    /* 0–0.9 */
    mask: Node<'float'>
    glow: Node<'float'>
}

export interface FungalLines {
    /* To the nearest line, in planet radii: along the ground, or across the picture with an `eye` */
    trunk: Node<'float'>
    thread: Node<'float'>
    /* 0–1; a trunk thins toward 0, and a thread ends there */
    trunkLife: Node<'float'>
    threadLife: Node<'float'>
    /* Unit directions off those lines, in the planet's frame */
    trunkOff: Node<'vec3'>
    threadOff: Node<'vec3'>
    /* A pulse is fract(travel × rings − phase × laps) */
    travel: Node<'float'>
}

/* Run these inside the host's Fn. `quality` is 0–1 and caps octaves; `time` is a loop's phase. */
export declare function fungalFlow(
    /* Unit, in the planet's frame, y through the poles */
    direction: Node<'vec3'>,
    seed: Node<'uint'>,
    /* One sample's width on the unit sphere, above 0 */
    footprint: Node<'float'>,
    quality: Node<'float'>,
): FungalPlace
export declare function fungalGround(place: FungalPlace, knobs: GroundKnobs, quality: Node<'float'>): FungalGround
/* Mommyship's network */
export declare function fungalVeins(place: FungalPlace, knobs: VeinKnobs, quality: Node<'float'>, time: Node<'float'>): FungalVeins
/* For big pixels; `eye` is the unit direction to a flat view's camera, in the planet's frame */
export declare function fungalLines(place: FungalPlace, knobs: LineKnobs, time: Node<'float'>, eye?: Node<'vec3'>): FungalLines
export declare function fungal(
    direction: Node<'vec3'>,
    seed: Node<'uint'>,
    knobs: FungalKnobs,
    footprint: Node<'float'>,
    quality: Node<'float'>,
    time: Node<'float'>,
): FungalGround & FungalVeins
