/* In the star's frame, y through the poles and down in PPP's picture */
export type Point = readonly [x: number, y: number, z: number]

export interface ProminenceKnobs {
    readonly seed: number
    // 0 is none, 0.3 a quiet Sun, 1 a raging Baby star
    readonly activity: number
    // 0.35 is a red dwarf's many small ones, 1 the Sun's, 3 a supergiant's few giants
    readonly scale: number
    // 0 is fine strands, 1 is heavy ropes; by default `scale` decides
    readonly thickness?: number
}

/* In heights: the reach of a wobbling strand and of a heavy rope, and a card's tallest breath */
export declare const HOOP_ROOM: number
export declare const ROPE_ROOM: number
export declare const BREATH: number

export declare const cross: (a: Point, b: Point) => Point
/* Unit direction along the ground. `heading` is in radians, and 0 runs pole to pole, so those arches stand side-on. */
export declare const alongOf: (at: Point, heading: number) => Point

export interface Site {
    // Unit
    readonly at: Point
    readonly heading: number
    readonly salt: number
    readonly kind: 'flame' | 'arch' | 'arcade'
    // Star radii: half the gap between the feet, and the height
    readonly half: number
    readonly tall: number
    readonly heat: number
    readonly rolls: readonly number[]
}
export declare const thicknessOf: (knobs: Pick<ProminenceKnobs, 'scale' | 'thickness'>) => number

export interface Roll { readonly wide: number, readonly lean: number, readonly skew: number, readonly bend: number, readonly ripple: number, readonly late: number }
/* Clock 0 is its first swell and 1 its last clump; `top` is in star radii */
export interface Eruption {
    readonly at: Point
    readonly along: Point
    readonly askew: Point
    readonly salt: number
    readonly top: number
    readonly rolls: readonly Roll[]
}
/* The core's place in `rolls` */
export declare const CORE: number
export declare const rollEruption: (at: Point, heading: number, salt: number, top: number) => Eruption
/* Star radii above the edge */
export declare const eruptionTop: (top: number) => number
export declare const launchTop: (scale: number) => number

export interface Growth {
    sites: Site[]
    // Star radii above the edge
    top: number
    /* `phase` is 0–1 over a loop */
    erupt: (phase: number, draw: (eruption: Eruption, clock: number) => void) => void
}
export declare const createGrowth: (knobs: ProminenceKnobs) => Growth
/* Star radii above the edge, for a clicked eruption */
export declare const launchReach: (scale: number) => number
/* Star radii above the edge */
export declare const prominenceReach: (knobs: ProminenceKnobs) => number
