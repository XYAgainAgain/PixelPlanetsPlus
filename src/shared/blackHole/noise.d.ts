import type { Node } from 'three/webgpu'

/* Two noises, 0–1, one cell per unit. They repeat after `wrap` cells, both ways. */
export declare const wrapNoise: (at: Node<'vec2'>, wrap: Node<'vec2'>, salt: Node<'uint'>) => Node<'vec2'>
/* For wrapPair, from a whole number. Salts add up. */
export declare const saltOf: (n: number | Node<'uint'>) => Node<'uint'>
/* wrapNoise at two places on one row, around 0 and added up by weight. Only x repeats, and `row` must not be negative. */
export declare const wrapPair: (x: Node<'vec2'>, row: Node<'float'>, wrap: Node<'float'>, salts: Node<'uvec2'>, weights: Node<'vec2'>) => Node<'vec2'>
