import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { createFire, createFireKnobs } from '../../../shared/star/prominences/fire.js'
import type { StarShared } from '../uniforms'
import { createBursts } from './bursts'
import { createCards } from './cards'
import { facingAt } from './parts'
import { createRopes } from './ropes'

export { MOST_LAUNCHED } from '../../../shared/star/prominences/fire.js'

const createKnobs = () => ({
    ...createFireKnobs(),
    // Share of a color step that dithers
    hatch: uniform(0.8),
    // Art pixels around every patch, for tests that look for a cut edge
    slack: uniform(0),
})
export type FireKnobs = ReturnType<typeof createKnobs>

export const createProminences = (u: StarShared) => {
    const knobs = createKnobs()
    const { cards, ropes, bursts, update, ...fire } = createFire({ BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute }, knobs)
    const colors = u.colors.map(({ value }) => value)
    return {
        ...fire,
        /* Draw after the disc, on a target whose depth is cleared each frame. Empty ones stay visible, so their shaders build before the first eruption. */
        meshes: [createCards(u, knobs, cards), createRopes(u, knobs, ropes), createBursts(u, knobs, bursts)],
        knobs,
        update: (phase: number, clocks?: readonly number[], fades?: readonly number[]): void => {
            update(phase, { squash: u.squash.value, colors, facing: (at) => facingAt(u, at) }, clocks, fades)
        },
    }
}
export type Prominences = ReturnType<typeof createProminences>
