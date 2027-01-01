import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createDitherMode } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { RING_TIME_MULT, discTurns, seedUniform, turned } from '../common'
import { PLANETS } from '../values'
import { SEEDED_COVERS, anchoredCover, anchoredLog } from '../covers'
import { createBlackHoleCoreLayer, createBlackHoleCoreUniforms } from '../layers/blackHoleCore'
import { createAccretionDiskLayer, createAccretionDiskUniforms } from '../layers/accretionDisk'

export const legacyBlackHoleMetadata = PLANETS.legacyBlackHole
const [CORE, DISK] = legacyBlackHoleMetadata.layers

export const createLegacyBlackHoleUniforms = (rootSeed: number) => {
    const pixels = uniform(100.0)
    const rotation = uniform(0.0)
    const seed = seedUniform(rootSeed)
    const ditherMode = createDitherMode()
    const core = createBlackHoleCoreUniforms(CORE, { pixels })
    const disk = createAccretionDiskUniforms(DISK, { planetPixels: pixels, rotation, seed, ditherMode })
    return { pixels, rotation, seed, ditherMode, tuning: createLayerTuning(legacyBlackHoleMetadata.layers), core, disk }
}
export type LegacyBlackHoleUniforms = ReturnType<typeof createLegacyBlackHoleUniforms>

export const reseedLegacyBlackHole = (u: LegacyBlackHoleUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateLegacyBlackHoleTime = (u: LegacyBlackHoleUniforms, t: number, pivot = 0): void => {
    // Clockwise as the phase rises, like every type
    u.disk.time.value = -(pivot === 0 ? t * RING_TIME_MULT : t * RING_TIME_MULT + pivot * 100 * Math.PI * DISK.timeSpeed * 0.5)
}

export const setLegacyBlackHoleCustomTime = (u: LegacyBlackHoleUniforms, t: number, pivot = 0): void => {
    // 100π, not Godot's 314.15, closes the disk's turn and wobble in one export cycle
    u.disk.time.value = -(pivot === 0 ? t * 100 * Math.PI * DISK.timeSpeed * 0.5 : turned(t, pivot) * 100 * Math.PI * DISK.timeSpeed * 0.5)
}

const buildLegacyBlackHoleLayers = (u: LegacyBlackHoleUniforms) => {
    const [core, disk] = u.tuning.layers
    return [
        createBlackHoleCoreLayer(core, u.core),
        createAccretionDiskLayer(disk, u.disk),
    ]
}

export const createLegacyBlackHole = (rootSeed: number) => {
    const uniforms = createLegacyBlackHoleUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.legacyBlackHole, (step) => { uniforms.disk.diskCut.value = anchoredLog(step, 1.3, 0.15, 0.02) })
    return {
        uniforms, buildLayers: () => buildLegacyBlackHoleLayers(uniforms), ...knob,
        // Mirrors accretionDisk.ts's plane, without its lensing
        dragPhase: (from: { x: number, y: number }, to: { x: number, y: number }): number =>
            discTurns(from, to, uniforms.rotation.value + (DISK.rotationOffset ?? 0), 1.3, uniforms.disk.ringPerspective.value)
                * 2 * Math.PI / (RING_TIME_MULT * uniforms.disk.timeSpeed.value * 3),
    }
}
