import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform } from '../common'
import { PLANETS } from '../values'
import { createPlanetUnderLayer, createPlanetUnderUniforms } from '../layers/planetUnder'
import { createLakesLayer, createLakesUniforms } from '../layers/lakes'
import { createCloudLayer, createCloudUniforms } from '../layers/cloudLayer'

const [LAND, LAKES, CLOUDS] = PLANETS.iceWorld.layers

export const createIceWorldUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(LAND.pixels),
        rotation: uniform(0.0),
        rig: createLightRig(),
        seed: seedUniform(rootSeed),
    }
    const land = createPlanetUnderUniforms(LAND, shared)
    const lakes = createLakesUniforms(LAKES, shared)
    const clouds = createCloudUniforms(CLOUDS, shared)
    return { ...shared, tuning: createLayerTuning(PLANETS.iceWorld.layers, [0, 1]), land, lakes, clouds }
}
export type IceWorldUniforms = ReturnType<typeof createIceWorldUniforms>

export const reseedIceWorld = (u: IceWorldUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateIceWorldTime = (u: IceWorldUniforms, t: number): void => {
    const [land, lakes, clouds] = u.tuning.layers
    u.land.time.value = t * layerRate(land)
    u.lakes.time.value = t * layerRate(lakes)
    u.clouds.time.value = t * layerRate(clouds)
}

export const setIceWorldCustomTime = (u: IceWorldUniforms, t: number): void => {
    const [land, lakes, clouds] = u.tuning.layers
    u.land.time.value = t * getMultiplier(land.size, land.timeSpeed)
    u.lakes.time.value = t * getMultiplier(lakes.size, lakes.timeSpeed)
    u.clouds.time.value = t * getMultiplier(clouds.size, clouds.timeSpeed)
}

const buildIceWorldLayers = (u: IceWorldUniforms) => {
    const [land, lakes, clouds] = u.tuning.layers
    return [
        createPlanetUnderLayer(land, u.land),
        createLakesLayer(lakes, u.lakes),
        createCloudLayer(clouds, u.clouds),
    ]
}

export const createIceWorld = (rootSeed: number) => {
    const uniforms = createIceWorldUniforms(rootSeed)
    return {
        uniforms,
        buildLayers: () => buildIceWorldLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[1]),
        cover: { uniform: uniforms.clouds.cloudCover, forSeed: () => CLOUDS.cloudCover },
    }
}
