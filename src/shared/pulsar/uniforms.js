import { deriveSeed } from '../rng.js'
import { PERIOD } from './noise.js'
import { beamShapeOf, tubeOf } from './spec.js'

// Laps a loop
const SPARK_RUNS = 3

const turnOf = (turns) => {
    const angle = (turns - Math.floor(turns)) * 2 * Math.PI
    return [Math.cos(angle), Math.sin(angle)]
}

export const uniformsOf = (spec, seed, exposure, phase) => ({
    salt: deriveSeed(seed, 31),
    churn: [...turnOf(-3 * phase), ...turnOf(2 * phase)],
    flow: phase % 1 * PERIOD,
    pulse: exposure.pulse * spec.pulse,
    flare: exposure.flare,
    beam: beamShapeOf(spec),
    ...tubeOf(spec),
    run: phase * SPARK_RUNS % 1,
    tail: 1 / (0.08 + 0.14 * spec.field),
})
