import type { Node } from 'three/webgpu'

/* Where on the ramp a star's color lies: 0 is the first color, 1 the second, and so on. It can pass both ends. `count` is 7 unless given. */
export declare const rampStep: (heat: Node<'float'>, facing: Node<'float'>, count?: number) => Node<'float'>

/* PPP's palette step without the steps or the dither: a color between two neighbors, whole in the middle of its step.
   It mixes in the space it gets. PPP's look needs sRGB as written in the hex, so decode the result, not the colors. */
export declare const starRamp: (
    /* Finished, from starHeat() */
    heat: Node<'float'>,
    /* As in starHeat(), 0–1 */
    facing: Node<'float'>,
    /* Hottest first; a star has 7 */
    colors: readonly Node<'vec3'>[],
) => Node<'vec3'>
