import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning, ringPerspective, type PlanetKnobs } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, RING_TIME_MULT, seedUniform } from '../common'
import { createGasLayersLayer, createGasLayersUniforms, stormScales } from '../layers/gasLayers'
import { createRingLayer, createRingUniforms } from '../layers/ring'
import { PLANETS } from '../values'
import { SEEDED_COVERS, anchored, anchoredCover } from '../covers'

export const gasGiant2Metadata = PLANETS.gasGiant2
const [GAS_LAYERS, RING] = gasGiant2Metadata.layers

// stormCut at Cover 0, above every band value, and at Cover 1
const CALM_CUT = 1.15
const STORMY_CUT = 0.1

export const createGasGiant2Uniforms = (rootSeed: number) => {
    const pixels = uniform(100.0)
    const rotation = uniform(0.0)
    const rig = createLightRig()
    const seed = seedUniform(rootSeed)
    const gasLayers = createGasLayersUniforms(GAS_LAYERS, { pixels, rotation, rig, seed })
    const ring = createRingUniforms(RING, { planetPixels: pixels, rotation, rig, seed })
    return { pixels, rotation, rig, seed, tuning: createLayerTuning(gasGiant2Metadata.layers), gasLayers, ring }
}
export type GasGiant2Uniforms = ReturnType<typeof createGasGiant2Uniforms>

export const reseedGasGiant2 = (u: GasGiant2Uniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateGasGiant2Time = (u: GasGiant2Uniforms, t: number): void => {
    const [gasLayers] = u.tuning.layers
    u.gasLayers.time.value = t * layerRate(gasLayers)
    u.ring.time.value = t * RING_TIME_MULT
}

export const setGasGiant2CustomTime = (u: GasGiant2Uniforms, t: number): void => {
    const [gasLayers] = u.tuning.layers
    u.gasLayers.time.value = t * getMultiplier(gasLayers.size, gasLayers.timeSpeed)
    // 100π where Godot has 314.15, so one export cycle turns the ring exactly once.
    u.ring.time.value = t * 100 * Math.PI * RING.timeSpeed * 0.5
}

const buildGasGiant2Layers = (u: GasGiant2Uniforms) => {
    const [gasLayers, ring] = u.tuning.layers
    return [
        createGasLayersLayer(gasLayers, u.gasLayers),
        createRingLayer(ring, u.ring),
    ]
}

export const createGasGiant2 = (rootSeed: number) => {
    const uniforms = createGasGiant2Uniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.gasGiant2, (step) => {
        const cut = anchored(step, CALM_CUT, 0.625, STORMY_CUT)
        uniforms.gasLayers.stormCut.value = cut
        uniforms.gasLayers.stormScales.value.set(...stormScales(cut))
    })
    return {
        uniforms,
        ...knob,
        buildLayers: () => buildGasGiant2Layers(uniforms),
        aimRing: ({ ringRoll, ringPitch }: PlanetKnobs) => {
            uniforms.ring.ringRoll.value = -ringRoll * Math.PI / 180
            uniforms.ring.ringPerspective.value = ringPerspective(ringPitch, RING.ringPerspective)
        },
        // The bands scroll against time here, unlike every other fbm layer.
        phasePerQuad: () => -layerPhasePerQuad(uniforms.tuning.layers[0]),
    }
}
