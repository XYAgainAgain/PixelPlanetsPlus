import { uniform } from 'three/tsl'
import { convertSeed, createRng, deriveSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { createGasPlanetLayer, createGasPlanetUniforms } from '../layers/gasPlanet'
import { PLANETS } from '../values'

export const legacyGasGiantMetadata = PLANETS.legacyGasGiant
const [CLOUD, CLOUD2] = legacyGasGiantMetadata.layers

const cloudCoverForSeed = (rootSeed: number): number => {
    const [lo, hi] = CLOUD2.cloudCoverRange
    return lo + createRng(deriveSeed(rootSeed, 2)).next() * (hi - lo)
}

export const createLegacyGasGiantUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        rotation: uniform(0.0),
        rig: createLightRig(true),
        seed: seedUniform(rootSeed),
    }
    const cloud = createGasPlanetUniforms(CLOUD, shared)
    const cloud2 = createGasPlanetUniforms(CLOUD2, shared)
    cloud2.cloudCover.value = cloudCoverForSeed(rootSeed)
    return { ...shared, tuning: createLayerTuning(legacyGasGiantMetadata.layers), cloud, cloud2 }
}
export type LegacyGasGiantUniforms = ReturnType<typeof createLegacyGasGiantUniforms>

export const reseedLegacyGasGiant = (u: LegacyGasGiantUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateLegacyGasGiantTime = (u: LegacyGasGiantUniforms, t: number, pivot = 0): void => {
    const [cloud, cloud2] = u.tuning.layers
    u.cloud.time.value = pivot === 0 ? t * layerRate(cloud) : t * layerRate(cloud) + pivot * getMultiplier(cloud.size, cloud.timeSpeed)
    u.cloud2.time.value = pivot === 0 ? t * layerRate(cloud2) : t * layerRate(cloud2) + pivot * getMultiplier(cloud2.size, cloud2.timeSpeed)
}

export const setLegacyGasGiantCustomTime = (u: LegacyGasGiantUniforms, t: number, pivot = 0): void => {
    const [cloud, cloud2] = u.tuning.layers
    u.cloud.time.value = pivot === 0 ? t * getMultiplier(cloud.size, cloud.timeSpeed) : turned(t, pivot) * getMultiplier(cloud.size, cloud.timeSpeed)
    u.cloud2.time.value = pivot === 0 ? t * getMultiplier(cloud2.size, cloud2.timeSpeed) : turned(t, pivot) * getMultiplier(cloud2.size, cloud2.timeSpeed)
}

const buildLegacyGasGiantLayers = (u: LegacyGasGiantUniforms) => {
    const [cloud, cloud2] = u.tuning.layers
    return [
        createGasPlanetLayer(cloud, u.cloud),
        createGasPlanetLayer(cloud2, u.cloud2),
    ]
}

export const createLegacyGasGiant = (rootSeed: number) => {
    const uniforms = createLegacyGasGiantUniforms(rootSeed)
    return {
        uniforms,
        buildLayers: () => buildLegacyGasGiantLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[1]),
        // Cloud, below it, is the opaque base at threshold 0; raising that would punch holes in the planet.
        cover: { uniform: uniforms.cloud2.cloudCover, forSeed: cloudCoverForSeed },
    }
}
