import type { Node } from 'three/webgpu'

type Scalar = Node<'float'>

/* The haze and the flare each draw on a camera-facing card centered on the star, which must not write depth.
   `away` is the distance from the star's center to the ray, and `star` is its radius. */
export declare const haloGlow: (away: Scalar, star: Scalar, pulse: Scalar) => Scalar
/* PPP's steps: 1 halo, 2 shade, and 3 star. At or below 0 there is nothing to draw. */
export declare const haloValue: (glow: Scalar, pulse: Scalar) => Scalar

/* The four-pointed star as a beam crosses the eye. Hide its card while `flare` is 0. `spot` is the place on the card in body widths, and `thinnest` is the least half-width of an arm, about one screen pixel. */
export declare const crossFlare: (spot: Node<'vec2'>, flare: Scalar, pulse: Scalar, thinnest: Scalar) => {
    /* 1 in the middle to 0 at an arm's tip, and negative outside */
    shine: Scalar
    /* PPP's steps: 1 beam middle, 2 beam, and 3 white */
    value: Scalar
    /* The distance from an arm's center line, and the arm's half-width there. PPP cuts hard at `width`; a smooth host fades. */
    across: Scalar
    width: Scalar
}
