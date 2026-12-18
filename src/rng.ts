/* Mulberry32 ported from Cosmorph, so seeds match. Reads only a seed's low 32 bits. */
export interface Rng {
    next: () => number
    gauss: () => number
}

export function createRng(seed: number): Rng {
    let s = seed | 0
    function next(): number {
        s |= 0; s = s + 0x6D2B79F5 | 0
        let t = Math.imul(s ^ s >>> 15, 1 | s)
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
        return ((t ^ t >>> 14) >>> 0) / 4294967296
    }
    function gauss(): number {
        let u: number
        do { u = next() } while (u === 0)
        const v = next()
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    }
    return { next, gauss }
}

export function deriveSeed(rootSeed: number, salt: number): number {
    // XOR sees only the low 32 bits, so the rest of a long seed mixes in separately.
    const high = Math.floor(rootSeed / 2 ** 32)
    const rng = createRng((rootSeed ^ Math.imul(high, 0x85EBCA6B) ^ Math.imul(salt, 0x9E3779B1)) | 0)
    return Math.floor(rng.next() * 0x7FFFFFFF)
}

export const GODOT_DIRECTION = [12.9898, 78.233] as const

// Godot's set_seed repeats from 1000.
export const isGodotSeed = (sd: number): boolean => sd < 1000

// A direction whose cell step lands near a multiple of π within 8 cells repeats the noise.
const repeats = (x: number, y: number): boolean => {
    for (let row = 0; row <= 8; row++) {
        for (let column = row === 0 ? 1 : -8; column <= 8; column++) {
            const angle = Math.abs(column * x + row * y) % Math.PI
            if (Math.min(angle, Math.PI - angle) < 0.02) return true
        }
    }
    return false
}

/* Noise hash [multiplier, x, y]. Godot seeds keep their set_seed, except 0, which flattens the noise and reads as 1. */
export function convertSeed(sd: number): [number, number, number] {
    if (isGodotSeed(sd)) return [(sd || 1) / 100, ...GODOT_DIRECTION]
    const rng = createRng(deriveSeed(sd, 4))
    const multiplier = 5 + 5 * rng.next()
    for (;;) {
        // Angles under one turn keep the sine's argument small, where float32 is finest.
        const x = rng.next() * 2 * Math.PI
        const y = rng.next() * 2 * Math.PI
        if (!repeats(x, y)) return [multiplier, x, y]
    }
}
