import { uniform } from 'three/tsl'
import { convertSeed, createRng, deriveSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { PLANETS } from '../values'
import { createPlanetUnderLayer, createPlanetUnderUniforms } from '../layers/planetUnder'
import { createLandmassLayer, createLandmassUniforms } from '../layers/landMass'
import { createCloudLayer, createCloudUniforms } from '../layers/cloudLayer'

const [WATER, LAND, CLOUD] = PLANETS.islands.layers

/* Godot rerolls cloud_cover per seed (LandMasses.gd:22), so its scene's 0.415 never shows */
const cloudCoverForSeed = (rootSeed: number): number => {
    const [lo, hi] = CLOUD.cloudCoverRange
    return lo + createRng(deriveSeed(rootSeed, 3)).next() * (hi - lo)
}

export const createIslandsUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        // Axial tilt, Godot's "Rotation"
        rotation: uniform(0.0),
        rig: createLightRig(true),
        seed: seedUniform(rootSeed),
    }
    const water = createPlanetUnderUniforms(WATER, shared)
    const land = createLandmassUniforms(LAND, shared)
    const clouds = createCloudUniforms(CLOUD, shared)
    clouds.cloudCover.value = cloudCoverForSeed(rootSeed)
    return { ...shared, tuning: createLayerTuning(PLANETS.islands.layers), water, land, clouds }
}
export type IslandsUniforms = ReturnType<typeof createIslandsUniforms>

export const reseedIslands = (u: IslandsUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateIslandsTime = (u: IslandsUniforms, t: number, pivot = 0): void => {
    const [water, land, cloud] = u.tuning.layers
    u.water.time.value = pivot === 0 ? t * layerRate(water) : t * layerRate(water) + pivot * getMultiplier(water.size, water.timeSpeed)
    u.land.time.value = pivot === 0 ? t * layerRate(land) : t * layerRate(land) + pivot * getMultiplier(land.size, land.timeSpeed)
    u.clouds.time.value = pivot === 0 ? t * layerRate(cloud) : t * layerRate(cloud) + pivot * getMultiplier(cloud.size, cloud.timeSpeed)
}

export const setIslandsCustomTime = (u: IslandsUniforms, t: number, pivot = 0): void => {
    const [water, land, cloud] = u.tuning.layers
    u.clouds.time.value = pivot === 0 ? t * getMultiplier(cloud.size, cloud.timeSpeed) : turned(t, pivot) * getMultiplier(cloud.size, cloud.timeSpeed)
    u.water.time.value = pivot === 0 ? t * getMultiplier(water.size, water.timeSpeed) : turned(t, pivot) * getMultiplier(water.size, water.timeSpeed)
    u.land.time.value = pivot === 0 ? t * getMultiplier(land.size, land.timeSpeed) : turned(t, pivot) * getMultiplier(land.size, land.timeSpeed)
}

const buildIslandsLayers = (u: IslandsUniforms) => {
    const [water, land, cloud] = u.tuning.layers
    return [
        createPlanetUnderLayer(water, u.water),
        createLandmassLayer(land, u.land),
        createCloudLayer(cloud, u.clouds),
    ]
}

export const createIslands = (rootSeed: number) => {
    const uniforms = createIslandsUniforms(rootSeed)
    return {
        uniforms,
        buildLayers: () => buildIslandsLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[1]),
        cover: { uniform: uniforms.clouds.cloudCover, forSeed: cloudCoverForSeed },
    }
}
