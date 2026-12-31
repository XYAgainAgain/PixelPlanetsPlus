import type { Node } from 'three/webgpu'
import type { RibbonInk } from './ropes.js'

type Scalar = Node<'float'>
type Colors = readonly Node<'vec3'>[]

/* Each of these takes the place of PPP's palette steps, on values from a `soft` drawing. Colors mix in the space they come in, as in smoothTone(). */
export interface Glowing {
    color: Node<'vec3'>
    /* 0–1 */
    alpha: Scalar
    /* The share of what is behind that `alpha` 1 covers. Blend as color × alpha + behind × (1 − alpha × hides). */
    hides: Scalar | number
}
/* `past` is 0 over the disc and 1 off it, `colors` is the star's list of 12, and `soft` is the knob in FireKnobs */
export declare const smoothCard: (drawn: { heat: Scalar, leg: Scalar }, past: Scalar, colors: Colors, soft: Scalar) => Glowing
export declare const smoothRope: (heat: Scalar, across: Scalar, past: Scalar, colors: Colors, soft: Scalar) => Glowing
export declare const smoothRibbon: (ink: RibbonInk, across: Scalar, past: Scalar, colors: Colors) => Glowing
export declare const smoothBurst: (heat: Scalar, colors: Colors, soft: Scalar) => Glowing
