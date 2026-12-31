/* Plain numbers for the CPU, with no three.js */
export type Direction = readonly [number, number, number]

/* The magnetic pole in the star's frame, 28° from the spin axis */
export declare const POLE: Direction

export declare const dot: (a: Direction, b: Direction) => number
export declare const cross: (a: Direction, b: Direction) => Direction
export declare const scaled: (a: Direction, by: number) => Direction
export declare const shifted: (a: Direction, by: number) => Direction
/* a + b × by */
export declare const plus: (a: Direction, b: Direction, by?: number) => Direction
export declare const unit: (a: Direction) => Direction

export declare const saltAt: (seed: number, step: number) => number
export declare const askewAt: (a: Direction) => Direction
/* Whole numbers in. Three values 0–1, then −1 or 1. */
export declare const cellAt: (x: number, y: number, z: number, salt: number) => [number, number, number, number]
/* The first three of cellAt() */
export declare const cellVector: (x: number, y: number, z: number, salt: number) => Direction
