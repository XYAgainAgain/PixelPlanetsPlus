import { uniform } from 'three/tsl'
import { convertSeed, createRng, deriveSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { PLANETS } from '../values'
import { createPlanetUnderLayer, createPlanetUnderUniforms } from '../layers/planetUnder'
import { createLandmassLayer, createLandmassUniforms } from '../layers/landMass'
import { createCloudLayer, createCloudUniforms } from '../layers/cloudLayer'
import { createAtmosphereLayer, createAtmosphereUniforms } from '../layers/atmosphereLayer'

const [WATER, LAND, CLOUD] = PLANETS.islands.layers

/* Godot rerolls cloud_cover per seed (LandMasses.gd:22), so the tscn's 0.415 never survives; derive it or a seed URL wouldn't replay. */
const cloudCoverForSeed = (rootSeed: number): number => {
    const [lo, hi] = CLOUD.cloudCoverRange
    return lo + createRng(deriveSeed(rootSeed, 3)).next() * (hi - lo)
}

/* Fans seed, light, tilt, and pixels to every layer, like Godot's set_* calls. */
export const createIslandsUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        // Axial tilt, Godot's "Rotation" slider; the land layer adds its scene +0.2 offset
        rotation: uniform(0.0),
        rig: createLightRig(true),
        // Godot's converted-seed domain
        seed: seedUniform(rootSeed),
    }
    const water = createPlanetUnderUniforms(WATER, shared)
    const land = createLandmassUniforms(LAND, shared)
    const clouds = createCloudUniforms(CLOUD, shared)
    clouds.cloudCover.value = cloudCoverForSeed(rootSeed)
    const atmosphere = createAtmosphereUniforms(shared)
    return { ...shared, tuning: createLayerTuning(PLANETS.islands.layers), water, land, clouds, atmosphere }
}
export type IslandsUniforms = ReturnType<typeof createIslandsUniforms>

export const reseedIslands = (u: IslandsUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

/* Godot feeds each layer t·get_multiplier·k every frame (Planet.gd:_process); t is the phase */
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
        createAtmosphereLayer(u.atmosphere),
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
