import type { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Node } from 'three/webgpu'
import type { FireKnobs } from './fire.js'
import type { Site } from './growth.js'

type Scalar = Node<'float'>
type V4 = Node<'vec4'>

/* Star radii that a patch reaches under the ground */
export declare const ROOT: number
/* Half-widths from a row's middle to the far side of its last arch */
export declare const HOOP_SIDE: number
export declare const CARD_STEPS: number

/* The mesh of a patch: x runs −1 to 1 along the ground, y is 0 at the ground and 1 at the top */
export declare const createCardGeometry: (three: { BufferAttribute: typeof BufferAttribute, InstancedBufferAttribute: typeof InstancedBufferAttribute, InstancedBufferGeometry: typeof InstancedBufferGeometry }) => {
    geometry: InstancedBufferGeometry
    write: (sites: readonly Site[], scale: number) => void
}
export interface CardParts {
    /* xyz: foot, a unit direction in the star's frame. w: 1 for a flame, 0 for an arch, −1 for an arcade. */
    at: V4
    /* xyz: direction between the feet. w: heat. */
    way: V4
    /* Half-width, height, salt, and breaths per loop */
    size: V4
    odds: V4
}
export declare const readCard: () => CardParts
/* Multiplies the height; `phase` is 0–1 over a loop */
export declare const cardBreath: (card: Pick<CardParts, 'size' | 'odds'>, phase: Scalar) => Scalar
/* The most an arch can reach, in heights; a flame reaches 1 */
export declare const cardRoom: (thickness: Scalar) => Scalar

/* A point on one card. Lengths are star radii. */
export interface CardPoint {
    /* Along the ground from the foot, and above the ground */
    x: Scalar
    up: Scalar
    /* Half-width and height as seen, which can both shrink as the card turns away */
    wide: Scalar
    tall: Scalar
    /* `at.w`, `way.w`, `size.z`, and `size.w` */
    kind: Scalar
    heat: Scalar
    salt: Scalar
    breaths: Scalar
    odds: V4
    /* 0–1 over a loop */
    phase: Scalar
    /* The star's diameter on screen in pixels */
    samples: Scalar
}
/* Call it inside the host's Fn. `heat` is about 1 at its hottest, and 0.15 or less is sky; `leg` is 0 at a foot and rises with height. `soft` is for a star without a pixel grid. */
export declare const drawCard: (card: CardPoint, knobs: FireKnobs, soft?: boolean) => { heat: Scalar, leg: Scalar }
