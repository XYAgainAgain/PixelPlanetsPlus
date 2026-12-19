import type { LayerTuning, PlanetKnobs } from '../knobs'
import { createGasCloudsLayer, createGasUniforms, reseedGas, writeGas, type GasUniforms } from '../layers/gasClouds'
import { PLANETS } from '../values'
import { SEEDED_COVERS } from '../covers'
import { Color } from '../../palette'
import { DEFAULT_GAS, seededGasColors } from './gasGiantSpec'

export const gasGiantMetadata = PLANETS.gasGiant1

// Live units per turn; it divides the live wrap of 1,000.
export const GAS_GIANT_SPAN = 20

// Every knob is a uniform, so Scale and Detail never ask for a rebuild.
const steadyTuning = (): LayerTuning => ({ layers: gasGiantMetadata.layers, setSeed: () => false, set: () => false })

export const createGasGiantUniforms = () => ({ ...createGasUniforms(), tuning: steadyTuning() })
export type GasGiantUniforms = GasUniforms & { tuning: LayerTuning }

export const reseedGasGiant = (u: GasGiantUniforms, rootSeed: number): void => { reseedGas(u, rootSeed) }

// Wrapped before the 2π, so phase 1 draws exactly what phase 0 does. Pivot is a share of a turn.
// Negated: a rising phase slides the near side left, as on every type.
const turnAt = (turns: number, pivot: number): number => {
    const turned = -(pivot === 0 ? turns : turns + pivot)
    return (turned - Math.floor(turned)) * 2 * Math.PI
}

export const updateGasGiantTime = (u: GasGiantUniforms, t: number, pivot = 0): void => { u.turn.value = turnAt(t / GAS_GIANT_SPAN, pivot) }

export const setGasGiantCustomTime = (u: GasGiantUniforms, phase: number, pivot = 0): void => { u.turn.value = turnAt(phase, pivot) }

export const createGasGiant = () => {
    const uniforms = createGasGiantUniforms()
    return {
        uniforms,
        buildLayers: () => [createGasCloudsLayer(uniforms)],
        // The rim at the center travels π quad widths per turn.
        phasePerQuad: () => -GAS_GIANT_SPAN / Math.PI,
        spinsRigid: true,
        cover: { uniform: uniforms.coverThreshold, forSeed: SEEDED_COVERS.gasGiant1 },
        onKnobs: (knobs: PlanetKnobs) => {
            uniforms.tip.value = knobs.tip * Math.PI / 180
            writeGas(uniforms, knobs.gas ?? DEFAULT_GAS, knobs.scale, knobs.detail)
        },
        paletteForSeed: (seed: number) => seededGasColors(seed).map((hex) => Color.fromHex(hex)),
    }
}
