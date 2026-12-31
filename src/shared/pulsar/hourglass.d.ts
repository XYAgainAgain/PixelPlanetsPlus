import type { BufferGeometry, Node, UniformNode } from 'three/webgpu'
import type { Burst } from './bursts.js'
import type { StrokeSink } from './field.js'
import type { PulsarKnobs } from './spec.js'
import type { Wave } from './wobble.js'

type Scalar = Node<'float'>
type Vector = Node<'vec3'>

/* Thin sheets. The shader places their points, so one geometry of each kind serves every pulsar. */
export declare const hourglassGeometry: () => BufferGeometry
/* `layers` are the arcs' sheets, as shares of the field's size: three close together by default, whose light adds up */
export declare const arcGeometry: (layers?: readonly number[]) => BufferGeometry
/* The hourglass's radius at the star */
export declare const throatOf: (spec: Pick<PulsarKnobs, 'star'>) => number

/* Radii in the host's units: the ball, and the field's ring and tube */
export interface Shape {
    star: Scalar
    ring: Scalar
    tube: Scalar
}
interface Sheet {
    /* The material's positionNode, in the star's frame */
    place: Vector
    /* The same for the fragment stage */
    point: Vector
}
/* The wobble as uniforms. `at` gives width, then the middle's x and z, in star radii, at a place along the wall, 0–1. */
export interface Bend {
    at: (up: Scalar, lower: Node<'bool'>) => Vector
    ripple: UniformNode<'float', number>
    period: UniformNode<'uint', number>
    force: UniformNode<'float', number>
    write: (wobble: Pick<Wave, 'upper' | 'lower' | 'ripple' | 'period' | 'force'>) => void
}
export declare const createBend: () => Bend
/* A point near the wall, moved with the wobble, for lines and arcs that ride on it. For the vertex stage. */
export declare const bent: (point: Vector, shape: Pick<Shape, 'star' | 'ring'>, bend: Bend) => Vector
/* A side's length along its wall, in star radii, for wobbleAt */
export declare const wallOf: (spec: Pick<PulsarKnobs, 'star' | 'size' | 'thickness'>) => number
/* The shells' share of their full length, 0.35–1 */
export declare const lengthOf: (spec: Pick<PulsarKnobs, 'beamLength'>) => number

/* The beams, flared along the inner wall of the field's torus. For a mesh with hourglassGeometry and DoubleSide. `throat` is throatOf, or more to keep it a pixel wide. */
export declare const hourglass: (shape: Pick<Shape, 'star' | 'tube'> & { throat: Scalar, length: Scalar }, bend: Bend) => Sheet & {
    /* On beamValue's steps: about 7 at the star to 1 at the rim. `eye` is in the star's frame. */
    light: (eye: Vector, motion: {
        /* `flow`, `period`, `sweep`, `way`, `trail`, and `blur` are flowAt's, and `spin` is its `drift`. The light runs outward with `flow`. */
        flow: Scalar
        period: Node<'uint'>
        salt: Node<'uint'>
        /* Radians that the pattern has turned */
        spin: Scalar
        /* How much of the fine grain shows: 1 for `grain` at 0.5 */
        detail: Scalar
        sweep: Node<'vec2'>
        way: Scalar
        trail: Scalar
        /* 1 by default */
        wake?: Scalar
        blur: Scalar
        /* The knobs `beamWidth` and `glow` */
        width: Scalar
        glow: Scalar
        /* wobbleAt's values */
        pole: Scalar
        pulse: Scalar
        /* 0–1: extra light toward the rim, so that a small one still reads as a white bow tie among stars */
        bold: Scalar
    }) => Scalar
    /* 0–1: how far the light may veil what is behind it, instead of only adding to it. 0 at the star. */
    body: Scalar
    /* From the eye, for nearDim */
    distance: (eye: Vector) => Scalar
}
/* Broad strands of light that whip around the outside of the field. For arcGeometry and DoubleSide. `light` is 0 to about 5. */
export declare const fieldArcs: (shape: Pick<Shape, 'ring' | 'tube'>) => Sheet & {
    /* flowAt's `bursts`, and its whole result as `now` */
    write: (bursts: readonly Burst[], now: { readonly trail: number, readonly rate: number, readonly blur: number }) => void
    light: (eye: Vector, motion: { salt: Node<'uint'>, rate: Scalar, blur: Scalar }) => Scalar
}

/* Thin lines on the same flare, for createStrokes. Their pulses run outward. */
export declare const buildFlares: (spec: PulsarKnobs & { readonly seed: number }, strokes: StrokeSink) => void
