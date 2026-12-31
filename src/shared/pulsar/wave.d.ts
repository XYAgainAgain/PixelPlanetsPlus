export declare const fraction: (value: number) => number
/* Gradient noise, mostly −0.6 to 0.6, one cell per unit. `across` and `along` are whole cells after which it repeats along x and y. */
export declare const noise3: (x: number, y: number, z: number, across?: number, along?: number) => number
/* A rate that runs a whole number of cycles in `loop` seconds, or `rate` unchanged without a loop */
export declare const closing: (rate: number, loop?: number) => number
/* Noise cells in a loop, as a power of two from 4 to 4096, for swingIn */
export declare const cellsIn: (rate: number, loop: number) => number
