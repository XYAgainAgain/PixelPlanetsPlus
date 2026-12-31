import type { Node } from 'three/webgpu'
import type { DeadUniforms } from './surface.js'

/* The glow, on a card through the star's center that always faces the camera. For a flat mesh with corners at ±1, such as PlaneGeometry(2, 2).
   The material is transparent, writes no depth, tests it, and needs both sides. The uniforms' looks must have a `glow`. */
export declare const deadGlow: (uniforms: DeadUniforms) => {
    /* In the star's frame and star radii, so a y-up mesh negates y */
    position: Node<'vec3'>
    /* Color as shown on screen (sRGB), and alpha */
    screen: Node<'vec4'>
    /* The same as the host blends it, for a `colorNode`; see ../light.d.ts */
    color: Node<'vec4'>
}
