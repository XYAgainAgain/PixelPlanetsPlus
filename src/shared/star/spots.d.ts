import type { Node, UniformArrayNode, Vector4 } from 'three/webgpu'

export declare const SPOT_GROUPS: number
export declare const SPOT_MARKS: number

/* Full of Vector4s, which placeSpots() sets in place */
export type SpotArray = { readonly array: readonly Vector4[] } | UniformArrayNode<'vec4'>
export interface SpotArrays {
    /* SPOT_GROUPS long, first to appear first. xyz: center on the star. w: cover where it appears. */
    places: SpotArray
    /* SPOT_GROUPS long. x: lead spot's radius, in star radii. y: the group's farthest reach squared, as a chord. */
    sizes: SpotArray
    /* SPOT_GROUPS × SPOT_MARKS long, in lead-spot radii. xy: +x (east) and +y from the group's center, z: radius. w: part in the breathing, −1 to 1. */
    marks: SpotArray
}
/* The same three as uniforms, with nodeType 'vec4' */
export interface Spots {
    places: UniformArrayNode<'vec4'>
    sizes: UniformArrayNode<'vec4'>
    marks: UniformArrayNode<'vec4'>
    /* 0 (none) to 1 (most) */
    cover: Node<'float'>
}

export interface SpotReading {
    /* Unit; where the look reads instead, so its pattern bends around the spot */
    at: Node<'vec3'>
    /* 0–0.07, brightest beside a spot. Add it after the host's pass, not to the look's raw heat. */
    glow: Node<'float'>
    /* False inside a spot */
    clear: Node<'bool'>
    /* Where not `clear`: 0–1 and final, so it skips contrast, warmth, poles, and limb.
       On PPP's ramp of 7 even steps the core is 0.4 ÷ 7, the rim is about 1.7 ÷ 7, and bright bridges are 3.5 ÷ 7. */
    heat: Node<'float'>
    /* Only with `soft`: 0–1, the spot's share, to mix `heat` in by. It replaces `clear`. */
    mask: Node<'float'> | null
}

/* On the CPU. `seed` is the plain whole number, not spread. `scale` is 0 (no spots) or more; PPP uses 0–1.25, by star class. */
export declare const placeSpots: (spots: SpotArrays, seed: number, scale?: number) => void
/* `direction` (+y is down in PPP's picture, so a y-up sphere negates y), `seed`, `samples`, and `time`, as in StarLook */
/* Call it inside the host's Fn */
export declare const readSpots: (
    direction: Node<'vec3'>,
    seed: Node<'uint'>,
    spots: Spots,
    samples: Node<'float'>,
    time: Node<'float'>,
    /* For a star without a pixel grid */
    soft?: boolean,
) => SpotReading
