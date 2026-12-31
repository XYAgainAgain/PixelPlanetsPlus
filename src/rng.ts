import { createRng, deriveSeed } from './shared/rng.js'

export { createRng, deriveSeed, type Rng } from './shared/rng.js'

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
