import type { Node } from 'three/webgpu'

export declare const LAP: number
/* Value noise, 0–1, that repeats along x every LAP cells. y must stay above −512. */
export declare const flowNoise: (at: Node<'vec2'>, salt: Node<'float'>) => Node<'float'>
/* The `facing` from which an eruption also draws as a burst */
export declare const SEEN_FROM: number
/* `facing` is 1 straight at the eye and 0 at the edge. 0 is seen from the side, as arcs; 1 comes at the eye, as a burst. */
export declare const headOn: (facing: Node<'float'>) => Node<'float'>
