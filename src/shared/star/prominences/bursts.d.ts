import type { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Node } from 'three/webgpu'
import type { Eruption } from './growth.js'

type Scalar = Node<'float'>
type V4 = Node<'vec4'>

/* An eruption seen from above. Each instance is a quad with corners from (0, 0) to (1, 1). */
export declare const createBurstGeometry: (three: { BufferAttribute: typeof BufferAttribute, InstancedBufferAttribute: typeof InstancedBufferAttribute, InstancedBufferGeometry: typeof InstancedBufferGeometry }) => {
    geometry: InstancedBufferGeometry
    clear: () => void
    add: (eruption: Eruption, clock: number, fade?: number) => void
    send: () => void
}
export interface BurstParts {
    /* Unit direction in the star's frame, and size in star radii */
    at: V4
    /* Direction of one ground axis, and salt */
    way: V4
    /* In sizes: the ring's radius, the core's, the torn hole's, and the ring's height */
    size: V4
    /* Light, tear, ring thickness in sizes, and clock */
    look: V4
    /* Heat left after an early fade, 0–1 */
    left: Scalar
}
export declare const readBurst: () => BurstParts
/* Heights of the ring where the picture's middle sits */
export declare const BURST_MIDDLE: number
/* Half-width of the picture, in sizes */
export declare const burstRoom: (burst: Pick<BurstParts, 'size' | 'look'>) => Scalar

/* Call it inside the host's Fn. Returns heat, about 1 at its hottest. */
export declare const drawBurst: (burst: {
    /* Where this pixel's line of sight meets the plane `lift` above the ground, in sizes from its middle; x runs along `way` */
    onPlane: (lift: Scalar) => Node<'vec2'>
    salt: Scalar
    size: V4
    look: V4
    /* One size in pixels, times two */
    width: Scalar
    /* headOn() of its root */
    turned: Scalar
    left: Scalar
}) => Scalar
