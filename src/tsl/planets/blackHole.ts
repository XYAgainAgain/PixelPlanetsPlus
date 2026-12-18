import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createDitherMode } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { RING_TIME_MULT, seedUniform } from '../common'
import { PLANETS } from '../values'
import { SEEDED_COVERS, anchoredCover, anchoredLog } from '../covers'
import { createBlackHoleCoreLayer, createBlackHoleCoreUniforms } from '../layers/blackHoleCore'
import { createAccretionDiskLayer, createAccretionDiskUniforms } from '../layers/accretionDisk'

export const blackHoleMetadata = PLANETS.blackHole
const [CORE, DISK] = blackHoleMetadata.layers

export const createBlackHoleUniforms = (rootSeed: number) => {
    const pixels = uniform(100.0)
    const rotation = uniform(0.0)
    const seed = seedUniform(rootSeed)
    const ditherMode = createDitherMode()
    const core = createBlackHoleCoreUniforms(CORE, { pixels })
    const disk = createAccretionDiskUniforms(DISK, { planetPixels: pixels, rotation, seed, ditherMode })
    return { pixels, rotation, seed, ditherMode, tuning: createLayerTuning(blackHoleMetadata.layers), core, disk }
}
export type BlackHoleUniforms = ReturnType<typeof createBlackHoleUniforms>

export const reseedBlackHole = (u: BlackHoleUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateBlackHoleTime = (u: BlackHoleUniforms, t: number): void => {
    u.disk.time.value = t * RING_TIME_MULT
}

export const setBlackHoleCustomTime = (u: BlackHoleUniforms, t: number): void => {
    // 100π where Godot has 314.15, so the disk's turn and wobble both close at the end of one export cycle.
    u.disk.time.value = t * 100 * Math.PI * DISK.timeSpeed * 0.5
}

const buildBlackHoleLayers = (u: BlackHoleUniforms) => {
    const [core, disk] = u.tuning.layers
    return [
        createBlackHoleCoreLayer(core, u.core),
        createAccretionDiskLayer(disk, u.disk),
    ]
}

export const createBlackHole = (rootSeed: number) => {
    const uniforms = createBlackHoleUniforms(rootSeed)
    // The disk's cutoff: above the whole disk at Cover 0, Godot's untouched, nearly nothing at Cover 1
    const knob = anchoredCover(SEEDED_COVERS.blackHole, (step) => { uniforms.disk.diskCut.value = anchoredLog(step, 1.3, 0.15, 0.02) })
    return { uniforms, buildLayers: () => buildBlackHoleLayers(uniforms), ...knob }
}
