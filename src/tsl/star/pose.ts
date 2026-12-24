import type { AnyStar } from './choice'
import type { Point } from './prominences/growth'
import { SWELL } from './frame'
import { fraction } from './motion'
import { RIM_CUT } from './shape'
import { loopOf, type Star } from './spec'

export const DEGREE = Math.PI / 180
const TAU = 2 * Math.PI

export const turnOf = (star: Pick<AnyStar, 'pivot' | 'knobs'>, phase: number): number => fraction(star.pivot / 360 + loopOf(star.knobs).turns * phase) * TAU
export const beatOf = ({ knobs }: Star, phase: number): number => knobs.pulse * Math.sin(fraction(phase * loopOf(knobs).pulses) * TAU)
export const saltOf = (star: Pick<AnyStar, 'seed'>): number => Math.imul(star.seed, 0x9E3779B1) >>> 0

const hashOf = (x: number, y: number, z: number, salt: number): number => {
    let h = Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0x85EBCA77) ^ Math.imul(z, 0xC2B2AE3D) ^ Math.imul(salt, 0x27D4EB2F)
    h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D)
    h = Math.imul(h ^ (h >>> 12), 0x297A2D39)
    return (h ^ (h >>> 15)) >>> 0
}
/* Mirrors hashCell in ../layers/gasNoise.ts, bit for bit */
export const cellAt = (x: number, y: number, z: number, salt: number): readonly [number, number, number, number] => {
    const h = hashOf(x, y, z, salt)
    return [(h & 1023) / 1024, (h >>> 10 & 1023) / 1024, (h >>> 20 & 1023) / 1024, (h >>> 31) * 2 - 1]
}
/* Mirrors solidNoise in ../layers/gasNoise.ts */
const noiseAt = (at: readonly number[], salt: number): number => {
    const cell = at.map(Math.floor)
    const ease = at.map((value, i) => { const f = value - cell[i]!; return f * f * (3 - 2 * f) })
    const corner = (x: number, y: number, z: number): number => (hashOf(cell[0]! + x, cell[1]! + y, cell[2]! + z, salt) >>> 16) / 65536
    const mix = (from: number, to: number, share: number): number => from + (to - from) * share
    const row = (y: number): number => mix(mix(corner(0, y, 0), corner(0, y, 1), ease[2]!), mix(corner(1, y, 0), corner(1, y, 1), ease[2]!), ease[0]!)
    return mix(row(0), row(1), ease[1]!)
}
interface Edge { readonly tip: number, readonly turn: number, readonly phase: number, readonly churns: number, readonly outline: number, readonly salt: number }
/* Mirrors bulge() in shape.ts */
const bulgeAt = (x: number, y: number, { tip, turn, phase, churns, outline, salt }: Edge): number => {
    const long = Math.hypot(x, y)
    if (outline === 0 || long === 0) return 1
    const back = y / long * Math.sin(tip)
    const rim = [x / long * Math.cos(turn) - back * Math.sin(turn), y / long * Math.cos(tip), x / long * Math.sin(turn) + back * Math.cos(turn)]
    const swingAt = (freq: number, laps: number, reach: number, start: number, step: number): number => {
        const angle = fraction(phase * churns * laps) * TAU + start
        const path = [Math.sin(angle), Math.cos(angle), Math.sin(angle + 2.1)]
        return noiseAt(rim.map((value, i) => value * freq + path[i]! * reach), salt + step * 0x10001) * 2 - 1
    }
    return 1 + outline * (swingAt(1.7, 1, 0.35, 0, 90) * 0.72 + swingAt(5.3, -2, 0.3, 1, 91) * 0.28)
}

/* Mirrors surfacePoint in shape.ts. Star radii from the center, y down; null off the drawn disc. */
export const pointOnStar = (x: number, y: number, star: Star, pixels: number, phase: number): Point | null => {
    const { knobs } = star
    const grown = pixels * (1 + SWELL * beatOf(star, phase))
    const [across, down] = [x, y].map((value) => Math.floor(value * pixels / 2) * 2 / grown) as [number, number]
    const [tilt, tip, turn] = [-star.tilt * DEGREE, star.tip * DEGREE, turnOf(star, phase)]
    const level = [across * Math.cos(tilt) - down * Math.sin(tilt), across * Math.sin(tilt) + down * Math.cos(tilt)] as const
    const edge = bulgeAt(...level, { tip, turn, phase, churns: loopOf(knobs).churns, outline: knobs.outline, salt: saltOf(star) })
    const [lx, ly] = [level[0] / edge, level[1] / edge]
    const [c, s] = [Math.cos(tip), Math.sin(tip)]
    const flatten = 1 / knobs.squash ** 2
    const a = s * s * flatten + c * c
    const b = ly * s * c * (1 - flatten)
    const inside = b * b / a - (lx * lx + ly * ly * (c * c * flatten + s * s) - 1)
    if (inside <= RIM_CUT ** 2) return null
    const z = (Math.sqrt(inside * a) - b) / a
    const back = ly * s + z * c
    return [lx * Math.cos(turn) - back * Math.sin(turn), (ly * c - z * s) / knobs.squash, lx * Math.sin(turn) + back * Math.cos(turn)]
}
