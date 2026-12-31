import type { Exposure } from './motion.js'
import type { BeamShape, PulsarKnobs } from './spec.js'

/* Everything the shader halves read, for one frame. `phase` is 0–1 over a loop. */
export declare const uniformsOf: (spec: PulsarKnobs, seed: number, exposure: Exposure, phase: number) => {
    // uint32
    salt: number
    // Two turns, as cosine and sine
    churn: [number, number, number, number]
    // Noise cells
    flow: number
    // 0–1
    pulse: number
    flare: number
    beam: BeamShape
    // The field's torus
    ring: number
    tube: number
    // For the lines and arcs that createStrokes returns
    run: number
    tail: number
}
