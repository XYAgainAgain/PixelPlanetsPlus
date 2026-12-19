import { createRng, deriveSeed } from '../rng'
import { seededGiant } from './planets/gasGiantSpec'

/* A seed's starting cover as a Godot threshold, 1 − cover. Free of three.js, so link code can read it. */
const seededCover = (salt: number, least: number, most: number) =>
    (seed: number): number => 1 - (least + (most - least) * createRng(deriveSeed(seed, salt)).next())

const LEAST_LAVA = 0.14
const MOST_LAVA = 0.9

/* Squared, so thin channels outnumber floods */
export const lavaCover = (rootSeed: number): number =>
    LEAST_LAVA + (MOST_LAVA - LEAST_LAVA) * createRng(deriveSeed(rootSeed, 6)).next() ** 2

/* Shaders read how far the knob sits from the seed's value, so an untouched planet keeps its exact look. */
export const SEEDED_COVERS = {
    lavaWorld: (seed: number): number => 1 - lavaCover(seed),
    noAtmosphere: seededCover(30, 0.35, 0.65),
    asteroid: seededCover(31, 0.35, 0.65),
    legacyAsteroid: seededCover(32, 0.35, 0.65),
    terranDry: seededCover(33, 0.2, 0.5),
    legacyRingedGasGiant: seededCover(34, 0.35, 0.65),
    gasGiant1: (seed: number): number => 1 - seededGiant(seed).cover,
    star: seededCover(35, 0.35, 0.65),
    galaxy: seededCover(36, 0.35, 0.65),
    // Godot's disk is nearly full, so seeded high
    blackHole: seededCover(37, 0.75, 0.85),
} as const

/* −1 at Cover 0, 0 at the seed's cover, 1 at Cover 1; linear on each side */
export const coverStep = (seededThreshold: number, threshold: number): number => {
    const [cover, seeded] = [1 - threshold, 1 - seededThreshold]
    if (cover === seeded) return 0
    return cover < seeded ? cover / seeded - 1 : (cover - seeded) / (1 - seeded)
}

/* today is the value at the seed's cover */
export const anchored = (step: number, none: number, today: number, most: number): number =>
    step < 0 ? today + (none - today) * -step : today + (most - today) * step

export const anchoredLog = (step: number, none: number, today: number, most: number): number =>
    step === 0 ? today : Math.exp(anchored(step, Math.log(none), Math.log(today), Math.log(most)))

/* Registry cover hook; apply runs in settle, after the registry has asked for the seed's cover */
export const anchoredCover = (forSeed: (seed: number) => number, apply: (step: number, seededThreshold: number) => void) => {
    let seeded = 1
    const uniform = { value: 1 }
    return {
        cover: { uniform, forSeed: (seed: number): number => (seeded = forSeed(seed)) },
        settle: (): void => { apply(coverStep(seeded, uniform.value), seeded) },
    }
}
