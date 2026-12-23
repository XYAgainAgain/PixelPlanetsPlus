import { Break, Fn, If, Loop, clamp, cos, float, floor, fract, int, mix, mod, sin, smoothstep, uint, uvec3, uvec4, vec3, vec4 } from 'three/tsl'
import type { NF, NV3, NV4 } from '../../common'
import { every, four, type NU } from '../../layers/gasNoise'
import { askew, salted, swing } from '../noise'
import type { StarShared } from '../uniforms'

/* Radians, wrapped before any sine, so phase 1 is phase 0 to the bit */
const beat = (u: StarShared): NF => fract(u.phase.mul(u.churns)).mul(2 * Math.PI)

export const wrappedDrift = (u: StarShared, laps: number, reach: number, start = 0): NV3 => {
    const angle = beat(u).mul(laps).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.1))).mul(reach)
}

/* Mirrors solidNoise's hash (layers/gasNoise.ts), but returns all 8 corners, low z first */
const corners = (at: NV3, salt: NU): [NU, NU, NV3] => {
    const [X, Y, Z] = [0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D] as const
    const cell = floor(at).toVar()
    const low = uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(int(cell.z))).mul(uvec3(X, Y, Z)).toVar()
    const high = low.add(uvec3(X, Y, Z)).toVar()
    const plane = four(uvec4(low.x, high.x, low.x, high.x)).bitXor(four(uvec4(low.y, low.y, high.y, high.y))).bitXor(four(uvec4(salt.mul(uint(0x27D4EB2F))))).toVar()
    const hashed = (z: NU): NU => {
        const h = plane.bitXor(four(uvec4(z))).toVar()
        h.assign(h.bitXor(h.shiftRight(every(15))).mul(every(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(every(12))).mul(every(0x297A2D39)))
        return h.bitXor(h.shiftRight(every(15))).toVar()
    }
    return [hashed(low.z), hashed(high.z), at.sub(cell).toVar()]
}

/* Three noises, −1 to 1, from one hash per corner */
export const cellNoise = Fn(([at, salt]: [NV3, NU]): NV3 => {
    const [near, far, f] = corners(at, salt)
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const channel = (shift: number): NF => {
        const part = (h: NU): NV4 => vec4(h.shiftRight(every(shift)).bitAnd(every(1023)) as unknown as NV4)
        const side = mix(part(near), part(far), ease.z).toVar()
        const row = mix(side.xz, side.yw, ease.x).toVar()
        return mix(row.x, row.y, ease.y) as NF
    }
    return vec3(channel(2), channel(12), channel(22)).div(511.5).sub(1.0)
}).setLayout({ name: 'starCellNoise', type: 'vec3', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

/* xyz: the noise's slope. w: the noise, −1 to 1. */
export const slopedNoise = Fn(([at, salt]: [NV3, NU]): NV4 => {
    const [near, far, f] = corners(at, salt)
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const rise = f.mul(float(1.0).sub(f)).mul(6.0).toVar()
    const part = (h: NU): NV4 => vec4(h.shiftRight(every(16)) as unknown as NV4).div(32767.5).sub(1.0).toVar()
    const a = part(near)
    const b = part(far)
    const side = mix(a, b, ease.z).toVar()
    const deep = b.sub(a).toVar()
    const row = mix(side.xz, side.yw, ease.x).toVar()
    const deepRow = mix(deep.xz, deep.yw, ease.x).toVar()
    return vec4(
        mix(side.y.sub(side.x), side.w.sub(side.z), ease.y).mul(rise.x),
        row.y.sub(row.x).mul(rise.y),
        mix(deepRow.x, deepRow.y, ease.y).mul(rise.z),
        mix(row.x, row.y, ease.y),
    )
}).setLayout({ name: 'starSlopedNoise', type: 'vec4', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

/* About −1 to 1, 7 octaves at most. Each fades as its cells shrink from 3 art pixels to 1.2. */
export const grain = (u: StarShared, from: NV3, cells: NF, count: NF, step: number, reach: number): NF => {
    const sum = float(0.0).toVar()
    const weight = float(0.5).toVar()
    const place = vec3(from).toVar()
    const wide = u.pixels.mul(0.5).div(cells).toVar()
    const path = wrappedDrift(u, 1, reach, step).toVar()
    Loop(7, ({ i: octave }) => {
        const seen = smoothstep(1.2, 3.0, wide).mul(clamp(count.sub(float(octave)), 0.0, 1.0)).toVar()
        If(seen.lessThanEqual(0.0), () => { Break() })
        const way = float(1.0).sub(mod(float(octave), 2.0).mul(2.0))
        sum.addAssign(swing(place.add(path.mul(way)), salted(u, step).add(uint(octave))).mul(weight).mul(seen))
        place.assign(askew(place).mul(2.13).add(3.1))
        wide.divAssign(2.13)
        weight.mulAssign(0.55)
    })
    return sum
}

export const TAU = Math.PI * 2

export const orbit = (u: StarShared, laps: number, reach: number, start = 0): NV3 => {
    const turn = fract(u.phase.mul(u.churns).mul(Math.abs(laps))).toVar()
    const angle = turn.mul(Math.sign(laps) * TAU).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.0943951))).mul(reach)
}

export const loopOrbit = (u: StarShared, i: NF, reach: number): NV3 => {
    const dir = float(1.0).sub(mod(i, 2.0).mul(2.0))
    const laps = float(1.0).add(floor(i.mul(0.5)))
    const turn = fract(u.phase.mul(u.churns).mul(laps))
    const angle = turn.mul(TAU).mul(dir).add(i.mul(1.91)).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.0943951))).mul(reach)
}
