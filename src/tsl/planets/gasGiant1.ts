import { uniform } from 'three/tsl'
import { convertSeed, createRng, deriveSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform } from '../common'
import { createGasPlanetLayer, createGasPlanetUniforms } from '../layers/gasPlanet'
import { PLANETS } from '../values'

export const gasGiant1Metadata = PLANETS.gasGiant1
const [CLOUD, CLOUD2] = gasGiant1Metadata.layers

const cloudCoverForSeed = (rootSeed: number): number => {
    const [lo, hi] = CLOUD2.cloudCoverRange
    return lo + createRng(deriveSeed(rootSeed, 2)).next() * (hi - lo)
}

export const createGasGiant1Uniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        rotation: uniform(0.0),
        rig: createLightRig(),
        seed: seedUniform(rootSeed),
    }
    const cloud = createGasPlanetUniforms(CLOUD, shared)
    const cloud2 = createGasPlanetUniforms(CLOUD2, shared)
    cloud2.cloudCover.value = cloudCoverForSeed(rootSeed)
    return { ...shared, tuning: createLayerTuning(gasGiant1Metadata.layers), cloud, cloud2 }
}
export type GasGiant1Uniforms = ReturnType<typeof createGasGiant1Uniforms>

export const reseedGasGiant1 = (u: GasGiant1Uniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateGasGiant1Time = (u: GasGiant1Uniforms, t: number): void => {
    const [cloud, cloud2] = u.tuning.layers
    u.cloud.time.value = t * layerRate(cloud)
    u.cloud2.time.value = t * layerRate(cloud2)
}

export const setGasGiant1CustomTime = (u: GasGiant1Uniforms, t: number): void => {
    const [cloud, cloud2] = u.tuning.layers
    u.cloud.time.value = t * getMultiplier(cloud.size, cloud.timeSpeed)
    u.cloud2.time.value = t * getMultiplier(cloud2.size, cloud2.timeSpeed)
}

const buildGasGiant1Layers = (u: GasGiant1Uniforms) => {
    const [cloud, cloud2] = u.tuning.layers
    return [
        createGasPlanetLayer(cloud, u.cloud),
        createGasPlanetLayer(cloud2, u.cloud2),
    ]
}

export const createGasGiant1 = (rootSeed: number) => {
    const uniforms = createGasGiant1Uniforms(rootSeed)
    return {
        uniforms,
        buildLayers: () => buildGasGiant1Layers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[1]),
        // Cloud, below it, is the opaque base at threshold 0; raising that would punch holes in the planet.
        cover: { uniform: uniforms.cloud2.cloudCover, forSeed: cloudCoverForSeed },
    }
}
