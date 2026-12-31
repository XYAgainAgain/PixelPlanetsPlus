/* Seconds of a loop that several bodies share; absent on a lone star */
export interface SharedLoop { readonly loop?: number }
export interface StarSettings extends SharedLoop {
    /* Feature size, above 0; divides the cells */
    readonly scale: number
    /* Octaves to add */
    readonly detail: number
    readonly warmth: number
    readonly pulse: number
    /* Turns a minute; negative runs back */
    readonly rotation: number
    /* Churn cycles a minute */
    readonly churn: number
}
/* Names of looks, spelled as their exports; `mix` is 0–1, the second look's share */
export interface WornLooks {
    readonly first: string
    readonly second: string | null
    readonly mix: number
}

export declare const SWELL: number
export declare const fraction: (value: number) => number

/* Everything in a star repeats whole within one loop, which is phase 0–1 */
export interface Loop {
    // One turn, or one churn cycle on a star that only churns, or 24 on a star that does neither, unless the loop is shared
    readonly seconds: number
    readonly churns: number
    readonly pulses: number
    // Negative runs backward; past ±1 only in a shared loop
    readonly turns: number
}
export declare const loopOf: (knobs: Pick<StarSettings, 'rotation' | 'churn' | 'loop'>) => Loop
/* Radians, 0 to 2π, around the poles */
export declare const turnOf: (star: { /* Degrees */ readonly pivot: number, readonly knobs: Pick<StarSettings, 'rotation' | 'churn' | 'loop'> }, phase: number) => number
/* −`pulse` to `pulse` */
export declare const beatOf: (star: { readonly knobs: Pick<StarSettings, 'pulse' | 'rotation' | 'churn' | 'loop'> }, phase: number) => number

/* 1–7. `cells`, `scale`, and `pixels` must be above 0. `pixels` is the star's width; a smooth star passes half, because no pixel grid hides its finest noise. */
export declare const octavesFor: (cells: number, scale: number, detail: number, pixels: number) => number
/* For stars so coarse that one cell can fill the disc: `cells` multiplies, and `heat` adds */
export declare const tuningFor: (first: string, second: string | null, mix: number, cells: number) => { readonly cells: number, readonly heat: number }

interface Star {
    /* Per star radius, before `scale`, above 0 */
    readonly cells: number
    readonly knobs: StarSettings
}
/* What stays the same until the star changes */
export interface StillNumbers {
    readonly knobs: StarSettings
    readonly loop: Loop
    readonly count: number
    readonly warmth: number
}
export declare const stillNumbers: (star: Star, looks: WornLooks) => StillNumbers

export interface MovingNumbers {
    /* beatOf() */
    readonly beat: number
    /* Multiplies the star's size */
    readonly swell: number
    readonly cells: number
    readonly octaves: number
    readonly warmth: number
}
/* The shader's numbers that take more than one setting. `pixels` as in octavesFor(). */
export declare const movingNumbers: (still: StillNumbers, pixels: number, phase: number) => MovingNumbers
export declare const starNumbers: (star: Star, looks: WornLooks, pixels: number, phase: number) => MovingNumbers

/* A star's diameter on screen in pixels, 16–8,192, for writeStar(). Any mesh scale or parent works, because the eye is in the mesh's space. */
export declare const samplesAcross: (
    /* The camera in the star's frame or the mesh's, in equator radii */
    eye: { readonly x: number, readonly y: number, readonly z: number },
    /* The camera's, in degrees from top to bottom, as in PerspectiveCamera */
    fov: number,
    /* The picture's, in device pixels */
    height: number,
) => number
