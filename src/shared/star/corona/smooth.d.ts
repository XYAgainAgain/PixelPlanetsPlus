import type { Node } from 'three/webgpu'
import type { CoronaTone } from './tones.js'

/* A tone from a `soft` corona without the steps or the dither. `alpha` is 0–1 and not multiplied into `color`.
   It mixes in the space it gets, and PPP's look needs sRGB as written in the hex, so decode the result. */
export declare const smoothTone: (tone: CoronaTone, colors: readonly Node<'vec3'>[]) => { color: Node<'vec3'>, alpha: Node<'float'> }
