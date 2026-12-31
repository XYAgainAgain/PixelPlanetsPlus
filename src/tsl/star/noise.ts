import type { NV3 } from '../common'
import * as parts from '../../shared/star/parts.js'
import type { StarShared } from './uniforms'

export { hashCell, solidNoise } from '../../shared/noise.js'
export { askew, ridge, swing } from '../../shared/star/parts.js'

export const salted = (u: StarShared, step: number) => parts.salted(u.salt, step)

/* `laps` is rounds per churn; negative runs the other way */
export const drift = (u: StarShared, laps: number, reach: number, start = 0): NV3 => parts.drift(u.phase.mul(u.churns), laps, reach, start)
