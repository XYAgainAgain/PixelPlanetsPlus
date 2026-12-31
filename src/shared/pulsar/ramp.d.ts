import type { Node } from 'three/webgpu'

/* PPP's palette steps without the steps or the dither. `value` comes from any function in this folder whose name ends in Value, and `colors` are its steps, 1 first.
   It mixes in the space it gets. PPP's look needs sRGB as written in the hex, so decode the result, not the colors. */
export declare const pulsarRamp: (value: Node<'float'>, colors: readonly Node<'vec3'>[]) => {
    color: Node<'vec3'>
    /* 0 up to a value of 0.4, and 1 from 1.5. ballValue counts from 0 and covers the star, so add 1 to it and ignore this. */
    alpha: Node<'float'>
}
