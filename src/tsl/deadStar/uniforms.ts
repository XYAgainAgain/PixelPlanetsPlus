import { Vector3, Vector4 } from 'three/webgpu'
import { uniform, uniformArray } from 'three/tsl'
import { createStarShared, type Lit } from '../star/uniforms'
import { RAMP } from './palettes'
import { MOST_EVENTS } from './quakes'

export const createDeadShared = (lit: Lit | null = null) => ({
    /* `pixels` is the disc's width in art pixels, and `depth` is in shares of Pixels */
    ...createStarShared(lit, false),
    // The disc's width over Pixels
    size: uniform(1),
    // Real time per unit of phase; only the CPU reads it
    seconds: uniform(1),
    // Unit direction in the star's frame
    viewer: uniform(new Vector3(0, 0, 1)),
    // xyz: place on the star, w: age 0–1; `powers.x` is 0–1
    events: uniformArray<'vec4'>(Array.from({ length: MOST_EVENTS }, () => new Vector4(0, 0, 1, 0)), 'vec4'),
    powers: uniformArray<'vec4'>(Array.from({ length: MOST_EVENTS }, () => new Vector4()), 'vec4'),
    eventCount: uniform(0, 'int'),
})
export type DeadShared = ReturnType<typeof createDeadShared>

export const createLookKnobs = () => ({
    // Per star radius; Scale is already in it
    cells: uniform(3),
    // 1–7, already capped where cells pass under an art pixel
    octaves: uniform(4, 'int'),
    // Cover, Crystal, and Cracks, 0–1
    hot: uniform(0),
    grown: uniform(0),
    open: uniform(0),
})
export type LookKnobs = ReturnType<typeof createLookKnobs>

export const createHostKnobs = () => ({
    contrast: uniform(0.6),
    hatch: uniform(0.5),
    limb: uniform(0.4),
    warmth: uniform(0),
    ripples: uniform(0),
    twoFaced: uniform(0),
    scars: uniform(0),
    // 1 / (1 − rs/R), 1–2
    bend: uniform(1),
    // First face, second face, then scar and crack
    tones: uniformArray<'vec4'>(Array.from({ length: 2 * RAMP + 2 }, () => new Vector4(1, 1, 1, 1)), 'vec4'),
})
export type HostKnobs = ReturnType<typeof createHostKnobs>
