import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning, ringPerspective, type PlanetKnobs } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, RING_TIME_MULT, seedUniform, turned } from '../common'
import { createGasLayersLayer, createGasLayersUniforms, stormScales } from '../layers/gasLayers'
import { createRingLayer, createRingUniforms } from '../layers/ring'
import { PLANETS } from '../values'
import { SEEDED_COVERS, anchored, anchoredCover } from '../covers'

export const legacyRingedGasGiantMetadata = PLANETS.legacyRingedGasGiant
const [GAS_LAYERS, RING] = legacyRingedGasGiantMetadata.layers

// Above every band value
const CALM_CUT = 1.15
const STORMY_CUT = 0.1

export const createLegacyRingedGasGiantUniforms = (rootSeed: number) => {
    const pixels = uniform(100.0)
    const rotation = uniform(0.0)
    const rig = createLightRig(true)
    const seed = seedUniform(rootSeed)
    const gasLayers = createGasLayersUniforms(GAS_LAYERS, { pixels, rotation, rig, seed })
    const ring = createRingUniforms(RING, { planetPixels: pixels, rotation, rig, seed })
    return { pixels, rotation, rig, seed, tuning: createLayerTuning(legacyRingedGasGiantMetadata.layers), gasLayers, ring }
}
export type LegacyRingedGasGiantUniforms = ReturnType<typeof createLegacyRingedGasGiantUniforms>

export const reseedLegacyRingedGasGiant = (u: LegacyRingedGasGiantUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateLegacyRingedGasGiantTime = (u: LegacyRingedGasGiantUniforms, t: number, pivot = 0): void => {
    const [gasLayers] = u.tuning.layers
    u.gasLayers.time.value = pivot === 0 ? t * layerRate(gasLayers) : t * layerRate(gasLayers) + pivot * getMultiplier(gasLayers.size, gasLayers.timeSpeed)
    u.ring.time.value = pivot === 0 ? t * RING_TIME_MULT : t * RING_TIME_MULT + pivot * 100 * Math.PI * RING.timeSpeed * 0.5
}

export const setLegacyRingedGasGiantCustomTime = (u: LegacyRingedGasGiantUniforms, t: number, pivot = 0): void => {
    const [gasLayers] = u.tuning.layers
    u.gasLayers.time.value = pivot === 0 ? t * getMultiplier(gasLayers.size, gasLayers.timeSpeed) : turned(t, pivot) * getMultiplier(gasLayers.size, gasLayers.timeSpeed)
    // 100π, not Godot's 314.15, so one export cycle turns the ring exactly once
    u.ring.time.value = pivot === 0 ? t * 100 * Math.PI * RING.timeSpeed * 0.5 : turned(t, pivot) * 100 * Math.PI * RING.timeSpeed * 0.5
}

const buildLegacyRingedGasGiantLayers = (u: LegacyRingedGasGiantUniforms) => {
    const [gasLayers, ring] = u.tuning.layers
    return [
        createGasLayersLayer(gasLayers, u.gasLayers),
        createRingLayer(ring, u.ring),
    ]
}

export const createLegacyRingedGasGiant = (rootSeed: number) => {
    const uniforms = createLegacyRingedGasGiantUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.legacyRingedGasGiant, (step) => {
        const cut = anchored(step, CALM_CUT, 0.625, STORMY_CUT)
        uniforms.gasLayers.stormCut.value = cut
        uniforms.gasLayers.stormScales.value.set(...stormScales(cut))
    })
    return {
        uniforms,
        ...knob,
        buildLayers: () => buildLegacyRingedGasGiantLayers(uniforms),
        aimRing: ({ ringRoll, ringPitch, tip }: PlanetKnobs) => {
            uniforms.ring.ringRoll.value = -ringRoll * Math.PI / 180
            uniforms.ring.ringPerspective.value = ringPerspective(Math.min(90, Math.max(-90, ringPitch + tip)), RING.ringPerspective)
        },
        // Godot's bands drift against time, but the 3.3× faster turbulence sets the visible direction
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[0]),
    }
}
