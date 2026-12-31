export interface Wobble {
    /* 1 is as in Mommyship's galaxy: the throat swells to the star's width, and pinches shut and crosses itself, about once a second. 0 holds it still. */
    readonly strength?: number
    readonly speed?: number
}
export declare const WOBBLE: Required<Wobble>
/* Points along each side, from the star to the rim */
export declare const KNOTS: number

type Knot = [width: number, x: number, z: number]
export interface Wave {
    /* What each side adds to its radius, below 0 past the crossing, and where its middle strays to. One motion runs through the star, so the two sides match there and differ a little at their rims. */
    upper: Knot[]
    lower: Knot[]
    /* Noise cells for the rim's ripple, the cells before it repeats, and its height */
    ripple: number
    period: number
    force: number
    /* For the light, around 1: the flicker at the poles, 0.8–1.2, and the pulse toward the rims, 0.1–2.4. Always 1 when calm. */
    pole: number
    pulse: number
}
/* Any clock. `length` is a side's length along its wall. Lengths are star radii. With `loop`, everything repeats after that many seconds. */
export declare const wobbleAt: (seconds: number, length: number, seed: number, wobble?: Wobble, options?: { readonly calm?: boolean, readonly loop?: number | undefined }) => Wave
