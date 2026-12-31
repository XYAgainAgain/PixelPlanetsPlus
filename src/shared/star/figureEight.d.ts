/* Three equal stars that chase each other around a figure-eight. Free of three.js. */

/* The path's units: the least gap between two stars, and the farthest that one gets from the middle */
export declare const EIGHT_GAP: number
export declare const EIGHT_REACH: number
/* `share` is 0–1 of the period. The three stars are a third apart, and their middle stays at 0. */
export declare const eightAt: (share: number) => readonly [number, number]
