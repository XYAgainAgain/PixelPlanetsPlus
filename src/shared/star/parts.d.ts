import type { Node } from 'three/webgpu'

export declare const TAU: number

/* A separate salt per `step`, which is whole */
export declare const salted: (seed: Node<'uint'>, step: number) => Node<'uint'>
/* Turned, same length */
export declare const askew: (at: Node<'vec3'>) => Node<'vec3'>
/* solidNoise, −1 to 1 */
export declare const swing: (at: Node<'vec3'>, salt: Node<'uint'>) => Node<'float'>
/* 1 where `value` is 0, and 0 at ±1 */
export declare const ridge: (value: Node<'float'>) => Node<'float'>

/* Returns an offset for a noise's input: a closed path, each axis −`reach` to `reach`.
   `time` is in churn cycles, `laps` is whole rounds per cycle (negative runs back), and `start` is in radians. */
type Circle = (time: Node<'float'>, laps: number, reach: number, start?: number) => Node<'vec3'>
export declare const drift: Circle
export declare const wrappedDrift: Circle
export declare const orbit: Circle
/* The same kind of offset for octave `i`, which is whole and sets the laps, the direction, and the start */
export declare const loopOrbit: (time: Node<'float'>, i: Node<'float'>, reach: number) => Node<'vec3'>

/* Three smooth noises, −1 to 1, one cell per unit */
export declare const cellNoise: (at: Node<'vec3'>, salt: Node<'uint'>) => Node<'vec3'>
/* xyz: the noise's slope per unit. w: the noise, −1 to 1. */
export declare const slopedNoise: (at: Node<'vec3'>, salt: Node<'uint'>) => Node<'vec4'>
/* Summed octaves of swing(), about −1 to 1; each fades out as its cells near one sample */
export declare const grain: (
    from: Node<'vec3'>,
    seed: Node<'uint'>,
    /* As in StarLook */
    samples: Node<'float'>,
    /* Churn cycles */
    time: Node<'float'>,
    /* Per star radius, in the first octave */
    cells: Node<'float'>,
    /* Octaves, 0–7; a fraction fades the last one */
    count: Node<'float'>,
    /* Whole; picks the salt and where the motion starts */
    step: number,
    /* Motion, in cells */
    reach: number,
) => Node<'float'>
