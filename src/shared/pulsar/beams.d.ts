import type { Node } from 'three/webgpu'

type Scalar = Node<'float'>
type Vector = Node<'vec3'>

/* All in the star's frame. t counts along `way`, and it must grow toward the eye. */
export interface Ray {
    /* The point at t = 0. Keep it near the star, because a far one loses precision. */
    from: Vector
    /* Any length above 0. The light scales with 1 ÷ length, so a unit vector gives the true amount. */
    way: Vector
    /* The nearest opaque surface on the ray, as a t; anything lower is hidden. Very negative when there is none. */
    behind: Scalar
    /* The eye's t. Pass it when the camera can fly into a beam. */
    eye?: Scalar
    /* The point at t; by default `from` + `way` × t */
    at?: (t: Scalar) => Vector
}
/* The numbers of beamShapeOf in spec.js, as nodes */
export interface BeamNodes { star: Scalar, length: Scalar, foot: Scalar, spread: Scalar }

/* Call these inside the host's Fn, in this order. `axis` is a unit vector: the magnetic y axis for one beam, and its opposite for the other.
   `light` is 0 where the ray misses, about 1 through the middle of a beam, and more along it. `middle` is where most of that light sits. */
export declare const beamLight: (ray: Ray, axis: Vector, beam: BeamNodes, steps: Node<'int'>) => { light: Scalar, middle: Vector }
/* Multiplies `light`. `toward` is `middle` · the unit vector to the eye, and `flare` is the exposure's. */
export declare const beamNearness: (toward: Scalar, flare: Scalar) => Scalar
/* Knots and threads that stream outward, about −1.3 to 1.3. `at` is `middle`, `across` holds the magnetic x and z axes, and `side` is 1 or 2, one for each beam. */
export declare const beamGrain: (at: Vector, across: { x: Vector, z: Vector }, axis: Vector, side: number, beam: BeamNodes, flow: Scalar, salt: Node<'uint'>) => Scalar
/* 0.15 (no light) to about 10 at `grain` 0.5, and 15 at 1. PPP's palette steps are 1 deep, 2 middle, 3 beam, and 4 or more white. `grain` is the knob, and `noise` is beamGrain. */
export declare const beamValue: (light: Scalar, noise: Scalar, grain: Scalar, pulse: Scalar) => Scalar

/* 0.25–1, to multiply a beam's value by, so that one crossing the camera doesn't white out the screen. `distance` runs from the eye to the light and dims fully at 0.1, not at all from 1.1; `amount` is 0–1. */
export declare const nearDim: (distance: Scalar, amount: number) => Scalar
