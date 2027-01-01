import type { BufferGeometry, Node } from 'three/webgpu'
import type { ThreeModule } from './star.js'

/* From a mesh's y-up to the star's y-down, and back */
export declare const FLIP: Node<'vec3'>
export interface Balls {
    /* A geometry over the shared buffers. fit() has to run before it draws. End its use with giveBack(), not dispose(), because the buffers would go with it. */
    geometry: () => BufferGeometry
    giveBack: (geometry: BufferGeometry) => void
    /* Picks the facets for a ball `across` pixels wide, with the eye `away` of its radii from its center. A round star's edge is then at most 0.25 pixels off, or twice that near the view's corners,
       until `across` × `away`² ÷ (`away`² − 1) passes 6,600 and there are no more facets. A star with an `outline`, 0 by default, gets more of them. */
    fit: (geometry: BufferGeometry, across: number, away: number, outline?: number) => void
    /* Every geometry at once */
    dispose: () => void
}
export declare const createBalls: (THREE: ThreeModule) => Balls
/* The place on a ball that each pixel shows, worked out per pixel, so the mesh's facets don't show in the pattern */
export declare const createSight: (
    /* Where a unit direction's ground is, in the star's frame, or null on a round ball of radius 1 */
    pointOf: ((direction: Node<'vec3'>) => Node<'vec3'>) | null,
    /* The camera in the star's frame */
    eye: Node<'vec3'>,
    /* The squash and the pulse, which turn a ball of radius 1 into this one */
    scale: Node<'vec3'>,
) => {
    /* The material's positionNode, for a geometry from createBalls() */
    position: Node<'vec3'>
    /* The `direction` of starSurface() and deadSurface(). Call it inside the fragment Fn. */
    direction: () => Node<'vec3'>
}
