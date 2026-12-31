import type { Node, UniformArrayNode, Vector4 } from 'three/webgpu'
import type { Direction } from './numbers.js'

export interface Quake {
    /* Unit, in the star's frame */
    readonly at: Direction
    /* 0–1 of its 7 seconds */
    readonly age: number
    /* 0–1 */
    readonly power: number
}
/* The most quakes that a host's clicks may add */
export declare const CLICKED: number
export declare const MOST_EVENTS: number

/* 0–1, for a quake `age` of the way through its `seconds` */
export declare const powerAt: (age: number, seconds?: number) => number
/* `seed` is the plain whole number, `amount` is 0–1, and `phase` runs 0–1 over a loop. Each stream strikes a whole number of times per loop, so the loop closes. */
export declare const seededQuakes: (seed: number, amount: number, loopSeconds: number, phase: number) => Quake[]

/* What the shaders read. Both arrays are MOST_EVENTS long. */
export interface QuakeUniforms {
    /* xyz: place. w: age. */
    events: UniformArrayNode<'vec4'>
    /* x: power */
    powers: UniformArrayNode<'vec4'>
    eventCount: Node<'int'>
}
type QuakeArray = { readonly array: readonly Vector4[] } | UniformArrayNode<'vec4'>
/* Returns the number written, for `eventCount` */
export declare const writeQuakes: (arrays: { readonly events: QuakeArray, readonly powers: QuakeArray }, quakes: readonly Quake[]) => number
