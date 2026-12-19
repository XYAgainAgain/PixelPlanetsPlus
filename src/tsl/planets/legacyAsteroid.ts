import { uniform } from 'three/tsl'
import { convertSeed, createRng, deriveSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { seedUniform, turned } from '../common'
import {
    ROCK_CUTOFF,
    createAsteroidLayer,
    createAsteroidUniforms as createAsteroidLayerUniforms,
} from '../layers/legacyAsteroid'
import { PLANETS, type LayerValues } from '../values'
import { SEEDED_COVERS, anchoredCover } from '../covers'
import { craterFields } from '../layers/craters'

export const legacyAsteroidMetadata = PLANETS.legacyAsteroid
const [ASTEROID] = legacyAsteroidMetadata.layers

const fract = (value: number): number => value - Math.floor(value)

type Field = (x: number, y: number) => number

const silhouette = ([multiplier, directionX, directionY]: readonly [number, number, number], size: number, octaves: number, bias = 0): Field => {
    const rand = (x: number, y: number): number =>
        fract(Math.sin(x * directionX + y * directionY) * ASTEROID.noise.hash * multiplier)
    const noise = (x: number, y: number): number => {
        const [i, j] = [Math.floor(x), Math.floor(y)]
        const [a, b, c, d] = [rand(i, j), rand(i + 1, j), rand(i, j + 1), rand(i + 1, j + 1)]
        const [u, v] = [fract(x), fract(y)].map((f) => f * f * (3 - 2 * f)) as [number, number]
        return a + (b - a) * u + (c - a) * v * (1 - u) + (d - b) * u * v
    }
    return (x, y) => {
        let value = 0
        for (let octave = 0; octave < octaves; octave++) {
            value += noise(x * size * 2 ** octave, y * size * 2 ** octave) / 2 ** (octave + 1)
        }
        return Math.max(0, value + bias) - Math.hypot(x - 0.5, y - 0.5)
    }
}

const SAMPLES = 400
const samples = (field: Field): number[] =>
    Array.from({ length: SAMPLES }, (_, cell) => field((cell % 20) / 20, Math.floor(cell / 20) / 20))

// Share of the quad the body covers, or -1 when it reaches the quad's edge at some rotation.
const coverage = (field: Field): number => {
    for (const radius of [0.48, 0.5, 0.52, 0.54]) {
        for (let step = 0; step < 96; step++) {
            const angle = step / 96 * 2 * Math.PI
            if (field(0.5 + radius * Math.cos(angle), 0.5 + radius * Math.sin(angle)) >= ROCK_CUTOFF) return -1
        }
    }
    return samples(field).filter((value) => value >= ROCK_CUTOFF).length / SAMPLES
}

// Below this share of the quad a body reads as debris.
const SMALLEST_COVERAGE = 0.07

const MOST_DRAWS = 120

/* Noise size sets the character: 2 is one smooth lump, 7 a cluster of shards. A seed with no whole body at 12 sizes nudges its hash multiplier, and after MOST_DRAWS keeps the fullest draw. */
type AsteroidShape = { size: number, seed: [number, number, number], covered: number }

export const asteroidShape = (rootSeed: number): AsteroidShape => {
    const rng = createRng(deriveSeed(rootSeed, 5))
    const [smallest, largest] = ASTEROID.sizeRange
    const [multiplier, ...direction] = convertSeed(rootSeed)
    let best: AsteroidShape = { size: smallest, seed: [multiplier, ...direction], covered: -1 }
    for (let attempt = 0; attempt < MOST_DRAWS; attempt++) {
        const size = smallest * (largest / smallest) ** rng.next()
        const seed: [number, number, number] = [multiplier + 0.61 * Math.floor(attempt / 12), ...direction]
        const covered = coverage(silhouette(seed, size, ASTEROID.octaves))
        if (covered >= SMALLEST_COVERAGE) return { size, seed, covered }
        if (covered > best.covered) best = { size, seed, covered }
    }
    return best
}

/* How far the field must rise to keep the tuned size, since big features and few octaves can sink it under the edge; 0 for nearly every setting. */
export const asteroidLift = (seed: readonly [number, number, number], size: number, octaves: number, bias: number): number => {
    const sorted = samples(silhouette(seed, size, octaves, bias)).sort((a, b) => b - a)
    return Math.max(0, ROCK_CUTOFF - sorted[Math.ceil(SAMPLES * SMALLEST_COVERAGE) - 1]!)
}

export const createAsteroidUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        rotation: uniform(0.0),
        rig: createLightRig(),
        seed: seedUniform(rootSeed),
    }
    const asteroid = createAsteroidLayerUniforms(ASTEROID, shared)
    return { ...shared, tuning: createLayerTuning(legacyAsteroidMetadata.layers), asteroid }
}
export type AsteroidUniforms = ReturnType<typeof createAsteroidUniforms>

export const reseedLegacyAsteroid = (u: AsteroidUniforms, rootSeed: number): void => {
    const { size, seed } = asteroidShape(rootSeed)
    u.seed.value.set(...seed)
    u.asteroid.size.value = size
}

export const updateLegacyAsteroidTime = (u: AsteroidUniforms, t: number, pivot = 0): void => {
    setLegacyAsteroidCustomTime(u, t - Math.floor(t), pivot)
}

export const setLegacyAsteroidCustomTime = (u: AsteroidUniforms, t: number, pivot = 0): void => {
    // Negated: the rock turns clockwise on screen as the phase rises, matching every type's Rotation arrow
    u.asteroid.spin.value = -(pivot === 0 ? t : turned(t, pivot)) * Math.PI * 2.0
}

const buildAsteroidLayers = (u: AsteroidUniforms) => {
    const [asteroid] = u.tuning.layers
    return [
        createAsteroidLayer(asteroid, u.asteroid),
    ]
}

export const createLegacyAsteroid = (rootSeed: number) => {
    const uniforms = createAsteroidUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.legacyAsteroid, (step) => {
        const { keep, extra } = craterFields(step)
        uniforms.asteroid.keep.value = keep
        uniforms.asteroid.extra.value = extra
    })
    return {
        uniforms,
        cover: knob.cover,
        buildLayers: () => buildAsteroidLayers(uniforms),
        turns: true,
        // One turn takes as long as Islands takes to wrap.
        phaseRate: 1 / 25,
        settle: () => {
            knob.settle()
            const { nodes } = uniforms.tuning.layers[0] as LayerValues
            const { size, lift } = uniforms.asteroid
            lift.value = nodes
                ? asteroidLift(uniforms.seed.value.toArray(), size.value / nodes.scale.value, nodes.octaves.value, nodes.bias.value)
                : 0
        },
    }
}
