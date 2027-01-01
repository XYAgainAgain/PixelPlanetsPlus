import type { HoleUniforms } from './blackHole.js'
import type { HoleSpec, Palette, Pose } from './kinds.js'

/* phase: 0–1 through the loop; it wraps */
export declare const setPhase: (u: HoleUniforms, spec: HoleSpec, phase: number) => void
/* tip: 0 looks along the disk, 90 straight down on it. tilt leans it on the screen, and pivot turns it about its pole. */
export declare const setPose: (u: HoleUniforms, pose: Pose) => void
export declare const setColors: (u: HoleUniforms, palette: Palette) => void
