import { fract } from 'three/tsl'
import * as parts from '../../../shared/star/parts.js'
import type { StarLook } from '../../../shared/star/types.js'
import type { NF, NV3 } from '../../common'
import type { Field } from '../surface'
import type { StarShared, SurfaceKnobs } from '../uniforms'

export { cellNoise, slopedNoise } from '../../../shared/star/parts.js'

/* Churn cycles */
export const timeOf = (u: StarShared): NF => u.phase.mul(u.churns)
/* For a look that never wraps its time, so phase 1 is phase 0 to the bit */
export const wrappedTimeOf = (u: StarShared): NF => fract(u.phase).mul(u.churns)

export const fieldOf = (look: StarLook<SurfaceKnobs>, time = timeOf): Field => (at, u, k) => look(at, u.salt, k, u.pixels, time(u))

export const wrappedDrift = (u: StarShared, laps: number, reach: number, start = 0): NV3 => parts.wrappedDrift(timeOf(u), laps, reach, start)

export const grain = (u: StarShared, from: NV3, cells: NF, count: NF, step: number, reach: number): NF => parts.grain(from, u.salt, u.pixels, timeOf(u), cells, count, step, reach)
