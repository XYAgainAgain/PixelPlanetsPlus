import type { Node } from 'three/webgpu'

/* Cells along z before the noise repeats */
export declare const PERIOD: number
/* 0–1, one cell per unit */
export declare const loopNoise: (at: Node<'vec3'>, salt: Node<'uint'>) => Node<'float'>
/* The same noise, −1 to 1 */
export declare const swing: (at: Node<'vec3'>, salt: Node<'uint'>) => Node<'float'>
/* The same, but repeating after `period` cells along z, which must be a power of two */
export declare const swingIn: (at: Node<'vec3'>, salt: Node<'uint'>, period: Node<'uint'> | Node<'int'>) => Node<'float'>
