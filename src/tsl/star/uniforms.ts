import { Vector4 } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { createDitherMode } from '../lightRig'
import { SLOTS } from './spec'

// Surface slots at the start of SLOTS
export const RAMP = 7

/* Every knob is a uniform, so no slider recompiles a shader */
export const createStarShared = () => ({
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
    // Screen pixels from the picture's corner to a live crop's; counts only where the art is finer than the screen
    ditherCropOffset: uniform(0),
    // Half the depth the picture holds, in star widths; the star's rings set it
    depth: uniform(10),
    // Edge bulge, in star radii
    outline: uniform(0),
    squash: uniform(1),
    colors: SLOTS.map(() => uniform(new Vector4(1, 1, 1, 1))),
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
