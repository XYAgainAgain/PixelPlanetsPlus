import type { Node } from 'three/webgpu'

/* Light bending: which point of the star a camera sees, with ground from past the ball's edge at the rim */
interface SeenPoint {
    /* Unit */
    at: Node<'vec3'>
    /* The one in heat.js, negative off the disc */
    facing: Node<'float'>
}

/* For a flat disc and a camera infinitely far away. `at` is on the axes of `flat`, with z toward the camera, so turn it into the star's frame. */
export declare const seenPoint: (
    /* From the disc's center, 1 at its edge. x right and y down in PPP's picture, but any two axes across the view will do. */
    flat: Node<'vec2'>,
    /* 1 ÷ (1 − rs/R), 1 (none) to 2 */
    bend: Node<'float'>,
) => SeenPoint

/* For a sphere mesh and a camera at any distance outside the ball. All three directions are in the star's frame. */
export declare const seenOnBall: (
    /* As in DeadLook, on the near side of the ball */
    direction: Node<'vec3'>,
    /* The camera, in star radii */
    eye: Node<'vec3'>,
    bend: Node<'float'>,
) => SeenPoint
