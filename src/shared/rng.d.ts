export interface Rng {
    /* 0–1, never 1 */
    next: () => number
    /* Mean 0, deviation 1 */
    gauss: () => number
}
/* Reads only the seed's low 32 bits */
export declare function createRng(seed: number): Rng
/* 0 to 2³¹ − 2; a different stream for each whole `salt` */
export declare function deriveSeed(rootSeed: number, salt: number): number
/* A whole number to a uint32, so that neighboring seeds land far apart. Reads only the low 32 bits. */
export declare function spreadSeed(seed: number): number
