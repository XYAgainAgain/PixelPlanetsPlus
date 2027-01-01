import type { Node, UniformArrayNode, UniformNode, Vector4 } from 'three/webgpu'
import type { Shape } from './roche.js'

/* A star's teardrop as its shaders read it */
export interface Tide {
    /* Set by writeTide(). xy: the way to the point, as seen, level with the pole. z: 1 when stretched, or 0. w: 0–1, how far aside the point leans. */
    point: UniformNode<'vec4', Vector4>
    /* STEPS Vector4s, set by writeTide(): 1 ÷ the outline's distance at a step and the next, for both sides of the point */
    lobe: UniformArrayNode<'vec4'>
    /* The most that the edge sticks out past a round star, in star radii, with the Outline. The host sets it. */
    bumps: Node<'float'>
}
type Drawn = Pick<Tide, 'point' | 'lobe'>
type Vector = readonly [number, number, number]

/* Before each draw. `shape` is null for a round star. The vectors are outline()'s, turned so that y runs along the leaning pole. */
export declare const writeTide: (tide: Drawn, shape: Shape | null, toward: Vector, axis: Vector) => void

/* x: the outline's distance over a round star's, toward the unit vector `way`. y: 0–1, how far `way` turns from the point. Both are 1 on a round star. */
export declare const tideAt: (tide: Drawn, way: Node<'vec2'>) => Node<'vec2'>
/* The x of tideAt() */
export declare const tideEdge: (tide: Drawn, way: Node<'vec2'>) => Node<'float'>
/* tideEdge() on the CPU, as writeTide() last set it, toward a point of any length but 0 */
export declare const edgeToward: (tide: Drawn, x: number, y: number) => number
/* The most that the edge sticks out, in star radii: `bumps` while the star is stretched, else `outline` */
export declare const edgeBound: (star: { readonly tide?: Tide | null, readonly outline: Node<'float'> }) => Node<'float'>

/* A corona is lower over the point. `steps` is the y of tideAt(). x: its height over the round side's. y: 0–1 nearness. Both rest when the point faces the viewer. */
export declare const thinned: (tide: Pick<Tide, 'point'>, steps: Node<'float'>) => Node<'vec2'>
export interface BandTide {
    readonly point: Tide['point']
    /* tideEdge() and thinned() toward a unit vector */
    readonly edge: (way: Node<'vec2'>) => Node<'float'>
    readonly thin: (way: Node<'vec2'>) => Node<'vec2'>
}
export declare const bandTide: (tide: Drawn) => BandTide
/* A glow over the point, painted where it outshines `out`. A star that always shows one side to its partner needs it, because the corona's noise can leave the point bare for good. */
export declare const pointBand: (
    /* `h` and `reach` as in CoronaPlace and CoronaKnobs, `near` from thinned(), and `at` the place's `drifted` */
    place: { readonly h: Node<'float'>, readonly reach: Node<'float'>, readonly near: Node<'float'>, readonly at: Node<'vec3'>, readonly seed: Node<'uint'> },
    out: Node<'vec4'>,
    paint: (heat: Node<'float'>) => Node<'vec4'>,
) => void
