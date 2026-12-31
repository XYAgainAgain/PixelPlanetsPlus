import type { Node } from 'three/webgpu'

/* The star's churning surface. Call it inside the host's Fn. Returns heat, about 0 to 5: under 1 is PPP's shade, 1–2 its star color, and 2 or more its white core. */
export declare const ballValue: (
    /* Unit, in the frame that spins with the star: its dot products with the pose's three `star` axes */
    direction: Node<'vec3'>,
    salt: Node<'uint'>,
    view: {
        /* −1 to 1: the same surface point · the magnetic y axis, for the hot polar caps */
        polar: Node<'float'>
        /* 0 in the middle of the disc to 1 at its edge: √(1 − (normal · unit vector to the eye)²) */
        edge: Node<'float'>
        pulse: Node<'float'>
    },
    /* From uniformsOf in uniforms.js */
    churn: Node<'vec4'>,
) => Node<'float'>
