import type { LayerTuning } from '../knobs'
import { createRockBody } from '../rock/body'
import { createRockUniforms, writeCrowding, type AfterBuilds } from '../rock/surface'
import { PLANETS } from '../values'
import { SEEDED_COVERS, anchored, anchoredCover } from '../covers'

// Times the seed's craters at Cover 1
const MOST_CRATERS = 4

export const asteroidMetadata = PLANETS.asteroid

// Scale and Detail shape the mesh, so no setting rebuilds the shader.
const TUNING: LayerTuning = { layers: asteroidMetadata.layers, setSeed: () => false, set: () => false }

export const createAsteroid = (rootSeed: number, afterBuilds?: AfterBuilds) => {
    const uniforms = { ...createRockUniforms(asteroidMetadata.layers[0]), rotation: { value: 0 }, tuning: TUNING }
    const body = createRockBody(uniforms, rootSeed, uniforms.rotation, afterBuilds)
    // Whole hundredths keep rebuilds to real changes.
    const knob = anchoredCover(SEEDED_COVERS.asteroid, (step) => { body.setCraters(Math.round(anchored(step, 0, 1, MOST_CRATERS) * 100) / 100) })
    return {
        uniforms,
        buildLayers: () => [body.mesh],
        solid: body.solid,
        ...knob,
        // One tumble takes as long as Islands takes to wrap.
        phaseRate: 1 / 25,
        onKnobs: body.setKnobs,
        onLights: (lights: Parameters<typeof writeCrowding>[1]) => { writeCrowding(uniforms, lights) },
        dispose: body.dispose,
        reseed: (_: unknown, seed: number) => { body.reseed(seed) },
        updateTime: (_: unknown, time: number) => {
            body.setPhase(time)
            body.ask()
        },
        setCustomTime: (_: unknown, phase: number) => { body.setPhase(phase) },
    }
}
