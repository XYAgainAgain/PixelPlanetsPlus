import { abs, cos, dot, float, fract, sin, uint, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../common'
import { solidNoise } from '../layers/gasNoise'
import type { StarShared } from './uniforms'

export { hashCell, solidNoise } from '../layers/gasNoise'

export const salted = (u: StarShared, step: number) => u.salt.add(uint(step * 0x10001))

/* Value noise shows its grid where it lines up with the view, so every octave reads at a slant */
export const askew = (at: NV3): NV3 => vec3(
    dot(at, vec3(0.64, 0.48, -0.6)), dot(at, vec3(-0.6, 0.8, 0.0)), dot(at, vec3(0.48, 0.36, 0.8)),
)

/* `laps` is rounds per churn; negative runs the other way */
export const drift = (u: StarShared, laps: number, reach: number, start = 0): NV3 => {
    // Wrapped, so phase 1 is phase 0 to the bit
    const angle = fract(u.phase.mul(u.churns).mul(laps)).mul(2 * Math.PI).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.1))).mul(reach)
}

export const swing = (at: NV3, salt: ReturnType<typeof salted>): NF => (solidNoise(at, salt) as NF).mul(2.0).sub(1.0)

export const ridge = (value: NF): NF => float(1.0).sub(abs(value))
