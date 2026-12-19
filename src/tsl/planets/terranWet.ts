import { uniform } from 'three/tsl'
import { convertSeed, createRng, deriveSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { createCloudLayer, createCloudUniforms } from '../layers/cloudLayer'
import { createLandRiversLayer, createLandRiversUniforms } from '../layers/landRivers'
import { PLANETS } from '../values'

export const terranWetMetadata = PLANETS.terranWet
const [LAND, CLOUD] = terranWetMetadata.layers

const cloudCoverForSeed = (rootSeed: number): number => {
    const [lo, hi] = CLOUD.cloudCoverRange
    return lo + createRng(deriveSeed(rootSeed, 2)).next() * (hi - lo)
}

export const createTerranWetUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        rotation: uniform(0.0),
        rig: createLightRig(true),
        seed: seedUniform(rootSeed),
    }
    const land = createLandRiversUniforms(LAND, shared)
    const clouds = createCloudUniforms(CLOUD, shared)
    clouds.cloudCover.value = cloudCoverForSeed(rootSeed)
    return { ...shared, tuning: createLayerTuning(terranWetMetadata.layers), land, clouds }
}
export type TerranWetUniforms = ReturnType<typeof createTerranWetUniforms>

export const reseedTerranWet = (u: TerranWetUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateTerranWetTime = (u: TerranWetUniforms, t: number, pivot = 0): void => {
    const [land, cloud] = u.tuning.layers
    u.land.time.value = pivot === 0 ? t * layerRate(land) : t * layerRate(land) + pivot * getMultiplier(land.size, land.timeSpeed)
    u.clouds.time.value = pivot === 0 ? t * layerRate(cloud) : t * layerRate(cloud) + pivot * getMultiplier(cloud.size, cloud.timeSpeed) * 0.5
}

export const setTerranWetCustomTime = (u: TerranWetUniforms, t: number, pivot = 0): void => {
    const [land, cloud] = u.tuning.layers
    u.clouds.time.value = pivot === 0 ? t * getMultiplier(cloud.size, cloud.timeSpeed) * 0.5 : turned(t, pivot) * getMultiplier(cloud.size, cloud.timeSpeed) * 0.5
    u.land.time.value = pivot === 0 ? t * getMultiplier(land.size, land.timeSpeed) : turned(t, pivot) * getMultiplier(land.size, land.timeSpeed)
}

const buildTerranWetLayers = (u: TerranWetUniforms) => {
    const [land, cloud] = u.tuning.layers
    return [
        createLandRiversLayer(land, u.land),
        createCloudLayer(cloud, u.clouds),
    ]
}

export const createTerranWet = (rootSeed: number) => {
    const uniforms = createTerranWetUniforms(rootSeed)
    return {
        uniforms,
        buildLayers: () => buildTerranWetLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[0]),
        cover: { uniform: uniforms.clouds.cloudCover, forSeed: cloudCoverForSeed },
    }
}
