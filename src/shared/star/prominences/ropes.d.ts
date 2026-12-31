import type { BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Node } from 'three/webgpu'
import type { FireKnobs } from './fire.js'
import type { Emit } from './shapes.js'

type Scalar = Node<'float'>
type V4 = Node<'vec4'>

/* Each instance is one straight piece, on a quad with corners from (0, 0) to (1, 1) */
export declare const createRopeGeometry: (three: { BufferAttribute: typeof BufferAttribute, InstancedBufferGeometry: typeof InstancedBufferGeometry, InstancedInterleavedBuffer: typeof InstancedInterleavedBuffer, InterleavedBufferAttribute: typeof InterleavedBufferAttribute }) => {
    geometry: InstancedBufferGeometry
    /* Keeps the first `kept` pieces */
    clear: (kept?: number) => void
    add: Emit
    /* Uploads the pieces from `first` on */
    send: (first?: number) => void
    pieces: () => number
}
export interface RopeParts {
    /* Both ends in the star's frame, and star radii along the rope */
    from: V4
    to: V4
    /* Half-width in star radii at each end, then heat at each end */
    ends: V4
    /* Salt, glow, tear, and 1 to stay lit head-on */
    look: V4
    /* xyz: unit direction of the rope's ground. w: 1 for a rope that runs along it. */
    root: V4
    /* Neighbor knots; at a rope's end the end knot repeats, with w 1 */
    before: V4
    after: V4
}
export declare const readRope: () => RopeParts

export interface RopePoint {
    /* Star radii */
    along: Scalar
    /* −1 to 1, from side to side */
    across: Scalar
    /* `ends`' heat here */
    fuel: Scalar
    /* Half-width in pixels */
    wide: Scalar
    /* From the rope's middle in half-widths, on screen axes */
    bump: Node<'vec2'>
    /* `look`'s x, y, z, and w */
    salt: Scalar
    glow: Scalar
    tear: Scalar
    steady: Scalar
    /* headOn() of the rope's root, or 0 where `steady` */
    turned: Scalar
    /* How squarely the star's surface under this pixel faces the eye, 0–1, and whether the star is under it */
    deep: Scalar
    inside: Node<'bool'>
}
export interface RibbonInk {
    /* 0–1, how much the ribbon shows here */
    over: Scalar
    /* Over 0.12 is ribbon; it falls to its edges */
    solid: Scalar
    /* 0–1, fades with the rope */
    lively: Scalar
    /* 0–1, how dark */
    strength: Scalar
    /* −0.5 to 0.5 */
    broad: Scalar
    fine: Scalar
}
/* Call it inside the host's Fn. It calls one of the two functions in a branch: `ribbon` for a dark ribbon on the face, and `plasma` with a heat like drawCard()'s. */
export declare const drawRope: (rope: RopePoint, knobs: FireKnobs, inks: { ribbon: (ink: RibbonInk) => void, plasma: (heat: Scalar) => void }) => void
