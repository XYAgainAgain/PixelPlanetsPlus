import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createDitherMode } from '../lightRig'
import { createLayerTuning, tippedSquash, type PlanetKnobs } from '../knobs'
import { discTurns, seedUniform, turned } from '../common'
import { PLANETS } from '../values'
import { SEEDED_COVERS, anchored, anchoredCover } from '../covers'
import { createGalaxyLayer, createGalaxyUniforms as createGalaxyLayerUniforms } from '../layers/galaxy'

export const galaxyMetadata = PLANETS.galaxy
const [GALAXY] = galaxyMetadata.layers
// Radians per phase unit, near Godot's 0.56, so the live phase's wrap at 1,000 lands on 89 whole turns
const SPIN = 2 * Math.PI * 89 / 1000

export const createGalaxyUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(200.0),
        rotation: uniform(0.0),
        seed: seedUniform(rootSeed),
        ditherMode: createDitherMode(),
    }
    const galaxy = createGalaxyLayerUniforms(GALAXY, shared)
    return { ...shared, tuning: createLayerTuning(galaxyMetadata.layers), galaxy }
}
export type GalaxyUniforms = ReturnType<typeof createGalaxyUniforms>

export const reseedGalaxy = (u: GalaxyUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateGalaxyTime = (u: GalaxyUniforms, t: number, pivot = 0): void => {
    // Untuned on purpose: this time is a spin angle, so its speed must not follow Scale.
    // Negated: the face toward the viewer turns clockwise as the phase rises, as globes do seen from the north
    u.galaxy.time.value = -(pivot === 0 ? t * SPIN / GALAXY.timeSpeed : t * SPIN / GALAXY.timeSpeed + pivot * Math.PI * 2 * GALAXY.timeSpeed)
}

export const setGalaxyCustomTime = (u: GalaxyUniforms, t: number, pivot = 0): void => {
    u.galaxy.time.value = -(pivot === 0 ? t * Math.PI * 2 * GALAXY.timeSpeed : turned(t, pivot) * Math.PI * 2 * GALAXY.timeSpeed)
}

const buildGalaxyLayers = (u: GalaxyUniforms) => {
    const [galaxy] = u.tuning.layers
    return [
        createGalaxyLayer(galaxy, u.galaxy),
    ]
}

// The arms' reach at Cover 0, untouched, and at Cover 1
const BAREST_REACH = 0.3
const GODOT_REACH = 0.7
const FULLEST_REACH = 0.95
// Distance from the center to the quad's edge, in the layer's zoomed units
const QUAD_RIM = 0.6875
const NO_RIM = 10

export const createGalaxy = (rootSeed: number) => {
    const uniforms = createGalaxyUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.galaxy, (step) => {
        const reach = anchored(step, BAREST_REACH, GODOT_REACH, FULLEST_REACH)
        uniforms.galaxy.reach.value = reach
        // Past Godot's reach the arms could pass the quad's edge, so an ellipse inside it bounds them instead.
        uniforms.galaxy.rim.value = reach > GODOT_REACH ? QUAD_RIM : NO_RIM
    })
    return {
        uniforms, buildLayers: () => buildGalaxyLayers(uniforms), ...knob,
        onKnobs: ({ tip }: PlanetKnobs) => { uniforms.galaxy.tilt.value = tippedSquash(GALAXY.tilt, tip) },
        // Mirrors the layer's plane: Tilt undone, then y stretched by the squash; a rising phase turns it clockwise
        dragPhase: (from: { x: number, y: number }, to: { x: number, y: number }): number =>
            discTurns(from, to, uniforms.rotation.value + (GALAXY.rotationOffset ?? 0), 1, uniforms.galaxy.tilt.value) * 2 * Math.PI / SPIN,
    }
}
