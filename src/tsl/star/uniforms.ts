import { Vector2, Vector4 } from 'three/webgpu'
import { uniform, uniformArray } from 'three/tsl'
import { STEPS } from '../../shared/star/roche.js'
import type { Tide } from '../../shared/star/tide.js'
import type { NF, NV3, NV4 } from '../common'
import { createDitherMode } from '../lightRig'
import { SLOTS } from './spec'

// Surface slots at the start of SLOTS
export const RAMP = 7

const createTide = () => ({
    point: uniform(new Vector4(1, 0, 0, 0)),
    lobe: uniformArray<'vec4'>(Array.from({ length: STEPS }, () => new Vector4(1, 1, 1, 1)), 'vec4'),
    bumps: uniform(0),
}) satisfies Tide
export type StarTide = ReturnType<typeof createTide>

/* What light from outside adds to a surface: a partner's, or a nova's */
export interface Lit {
    /* `heat` is the surface's before this light, and `tint` is 0, 1, or 2 */
    readonly read: (at: NV3, rank: NF, heat: NF) => { readonly heat: NF, readonly tint: NF }
    readonly paint: (plain: NV4, step: NF, tint: NF) => NV4
}

/* Every knob is a uniform, so no slider recompiles a shader. A star with partners is `lit`, and unless it is dead, `tided`. */
export const createStarShared = (lit: Lit | null = null, tided = lit !== null) => ({
    pixels: uniform(128),
    // Art pixels across the picture
    frame: uniform(256),
    // Radians
    tilt: uniform(0),
    tip: uniform(0),
    turn: uniform(0),
    // The hand's share of the turn
    grip: uniform(0),
    phase: uniform(0),
    churns: uniform(1),
    salt: uniform(1, 'uint'),
    ditherMode: createDitherMode(),
    // Screen pixels from the star's frame to the target's corner; counts only where the art is finer than the screen
    ditherCropOffset: uniform(new Vector2()),
    // Half the depth the picture holds, in star widths; the star's rings set it
    depth: uniform(10),
    // Edge bulge, in star radii
    outline: uniform(0),
    squash: uniform(1),
    colors: SLOTS.map(() => uniform(new Vector4(1, 1, 1, 1))),
    tide: tided ? createTide() : null,
    lit,
})
export type StarShared = ReturnType<typeof createStarShared>

export const createSurfaceKnobs = () => ({
    // Convection cells per star radius
    cells: uniform(4),
    octaves: uniform(4, 'int'),
    threads: uniform(-0.6),
    contrast: uniform(0.6),
    patches: uniform(0.5),
    // Share of a color step that dithers
    hatch: uniform(0.5),
    limb: uniform(0.5),
    // The Heat knob plus the look's and the pulse's
    warmth: uniform(0),
    // Least heat of the edge shade; 0 lets it fall all the way
    limbFloor: uniform(0),
    poles: uniform(0),
    cover: uniform(0.6),
})
export type SurfaceKnobs = ReturnType<typeof createSurfaceKnobs>
