import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { PLANETS } from '../values'
import { createGroundLayer, createGroundUniforms } from '../layers/ground'
import { craterFields, createCratersLayer, createCratersUniforms } from '../layers/craters'
import { SEEDED_COVERS, anchoredCover } from '../covers'

const [GROUND, CRATERS] = PLANETS.noAtmosphere.layers

export const createNoAtmosphereUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(GROUND.pixels),
        rotation: uniform(0.0),
        rig: createLightRig(true),
        seed: seedUniform(rootSeed),
    }
    const ground = createGroundUniforms(GROUND, shared)
    const craters = createCratersUniforms(CRATERS, shared)
    return { ...shared, tuning: createLayerTuning(PLANETS.noAtmosphere.layers, [0, 1]), ground, craters }
}
export type NoAtmosphereUniforms = ReturnType<typeof createNoAtmosphereUniforms>

export const reseedNoAtmosphere = (u: NoAtmosphereUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateNoAtmosphereTime = (u: NoAtmosphereUniforms, t: number, pivot = 0): void => {
    const [ground, craters] = u.tuning.layers
    u.ground.time.value = pivot === 0 ? t * layerRate(ground) : t * layerRate(ground) + pivot * getMultiplier(ground.size, ground.timeSpeed)
    u.craters.time.value = pivot === 0 ? t * layerRate(craters) : t * layerRate(craters) + pivot * getMultiplier(craters.size, craters.timeSpeed)
}

export const setNoAtmosphereCustomTime = (u: NoAtmosphereUniforms, t: number, pivot = 0): void => {
    const [ground, craters] = u.tuning.layers
    u.ground.time.value = pivot === 0 ? t * getMultiplier(ground.size, ground.timeSpeed) : turned(t, pivot) * getMultiplier(ground.size, ground.timeSpeed)
    u.craters.time.value = pivot === 0 ? t * getMultiplier(craters.size, craters.timeSpeed) : turned(t, pivot) * getMultiplier(craters.size, craters.timeSpeed)
}

const buildNoAtmosphereLayers = (u: NoAtmosphereUniforms) => {
    const [ground, craters] = u.tuning.layers
    return [
        createGroundLayer(ground, u.ground),
        createCratersLayer(craters, u.craters, true),
    ]
}

export const createNoAtmosphere = (rootSeed: number) => {
    const uniforms = createNoAtmosphereUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.noAtmosphere, (step) => {
        const { keep, extra } = craterFields(step)
        uniforms.craters.keep.value = keep
        uniforms.craters.extra.value = extra
    })
    return {
        uniforms,
        ...knob,
        buildLayers: () => buildNoAtmosphereLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[1]),
    }
}
