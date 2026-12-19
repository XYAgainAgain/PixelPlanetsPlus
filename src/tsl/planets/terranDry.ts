import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { createDryTerranLayer, createDryTerranUniforms } from '../layers/dryTerran'
import { createCloudLayer, createCloudUniforms } from '../layers/cloudLayer'
import { SEEDED_COVERS, anchored, anchoredCover } from '../covers'
import { PLANETS } from '../values'

export const terranDryMetadata = PLANETS.terranDry
const [LAND, DUST] = terranDryMetadata.layers

// The dust field's cutoff at Cover 0, above the field's limit of 0.9375 at any Detail, then at Cover 1
export const CLEAR = 0.94
const STORM = 0.28
// The seeded look: this map sets each seed's cutoff between 0.78 and 0.28.
const seededCutoff = (threshold: number): number => 0.78 - 0.5 * (1 - threshold)

export const createTerranDryUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(100.0),
        rotation: uniform(0.0),
        rig: createLightRig(true),
        seed: seedUniform(rootSeed),
    }
    const land = createDryTerranUniforms(LAND, shared)
    const dust = createCloudUniforms(DUST, shared)
    dust.cloudCover.value = seededCutoff(SEEDED_COVERS.terranDry(rootSeed))
    return { ...shared, tuning: createLayerTuning(terranDryMetadata.layers), land, dust }
}
export type TerranDryUniforms = ReturnType<typeof createTerranDryUniforms>

export const reseedTerranDry = (u: TerranDryUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateTerranDryTime = (u: TerranDryUniforms, t: number, pivot = 0): void => {
    const [land, dust] = u.tuning.layers
    u.land.time.value = pivot === 0 ? t * layerRate(land) : t * layerRate(land) + pivot * getMultiplier(land.size, land.timeSpeed)
    u.dust.time.value = pivot === 0 ? t * layerRate(dust) : t * layerRate(dust) + pivot * getMultiplier(dust.size, dust.timeSpeed)
}

export const setTerranDryCustomTime = (u: TerranDryUniforms, t: number, pivot = 0): void => {
    const [land, dust] = u.tuning.layers
    u.land.time.value = pivot === 0 ? t * getMultiplier(land.size, land.timeSpeed) : turned(t, pivot) * getMultiplier(land.size, land.timeSpeed)
    u.dust.time.value = pivot === 0 ? t * getMultiplier(dust.size, dust.timeSpeed) : turned(t, pivot) * getMultiplier(dust.size, dust.timeSpeed)
}

const buildTerranDryLayers = (u: TerranDryUniforms) => {
    const [land, dust] = u.tuning.layers
    return [
        createDryTerranLayer(land, u.land),
        createCloudLayer(dust, u.dust),
    ]
}

export const createTerranDry = (rootSeed: number) => {
    const uniforms = createTerranDryUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.terranDry, (step, seeded) => {
        uniforms.dust.cloudCover.value = anchored(step, CLEAR, seededCutoff(seeded), STORM)
    })
    return {
        ...knob,
        uniforms,
        buildLayers: () => buildTerranDryLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[0]),
    }
}
