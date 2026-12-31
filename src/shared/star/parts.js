import { Break, Fn, If, Loop, abs, clamp, cos, dot, float, floor, fract, int, mix, mod, sin, smoothstep, uint, uvec3, uvec4, vec3, vec4 } from 'three/tsl'
import { solidNoise } from '../noise.js'

export const TAU = Math.PI * 2

export const salted = (seed, step) => seed.add(uint(step * 0x10001))

/* Value noise shows its grid where it lines up with the view, so every octave reads at a slant */
export const askew = (at) => vec3(
    dot(at, vec3(0.64, 0.48, -0.6)), dot(at, vec3(-0.6, 0.8, 0.0)), dot(at, vec3(0.48, 0.36, 0.8)),
)

export const swing = (at, salt) => solidNoise(at, salt).mul(2.0).sub(1.0)

export const ridge = (value) => float(1.0).sub(abs(value))

// The four circles below round differently, and dither shows the last bit, so they stay apart.
// Mirrored in corona/source.js and ../deadStar/pond.js.
export const drift = (time, laps, reach, start = 0) => {
    // Wrapped, so time 1 is time 0 to the bit
    const angle = fract(time.mul(laps)).mul(2 * Math.PI).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.1))).mul(reach)
}

export const wrappedDrift = (time, laps, reach, start = 0) => {
    const angle = fract(time).mul(2 * Math.PI).mul(laps).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.1))).mul(reach)
}

export const orbit = (time, laps, reach, start = 0) => {
    const turn = fract(time.mul(Math.abs(laps))).toVar()
    const angle = turn.mul(Math.sign(laps) * TAU).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.0943951))).mul(reach)
}

export const loopOrbit = (time, i, reach) => {
    const dir = float(1.0).sub(mod(i, 2.0).mul(2.0))
    const laps = float(1.0).add(floor(i.mul(0.5)))
    const turn = fract(time.mul(laps))
    const angle = turn.mul(TAU).mul(dir).add(i.mul(1.91)).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.0943951))).mul(reach)
}

/* Mirrors solidNoise's hash (../noise.js), but returns all 8 corners, low z first */
const corners = (at, salt) => {
    const [X, Y, Z] = [0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D]
    const cell = floor(at).toVar()
    const low = uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(int(cell.z))).mul(uvec3(X, Y, Z)).toVar()
    const high = low.add(uvec3(X, Y, Z)).toVar()
    const plane = uvec4(low.x, high.x, low.x, high.x).bitXor(uvec4(low.y, low.y, high.y, high.y)).bitXor(uvec4(salt.mul(uint(0x27D4EB2F)))).toVar()
    const hashed = (z) => {
        const h = plane.bitXor(uvec4(z)).toVar()
        h.assign(h.bitXor(h.shiftRight(uvec4(15))).mul(uvec4(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(uvec4(12))).mul(uvec4(0x297A2D39)))
        return h.bitXor(h.shiftRight(uvec4(15))).toVar()
    }
    return [hashed(low.z), hashed(high.z), at.sub(cell).toVar()]
}

/* One hash per corner feeds all three noises */
export const cellNoise = /*@__PURE__*/ Fn(([at, salt]) => {
    const [near, far, f] = corners(at, salt)
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const channel = (shift) => {
        const part = (h) => vec4(h.shiftRight(uvec4(shift)).bitAnd(uvec4(1023)))
        const side = mix(part(near), part(far), ease.z).toVar()
        const row = mix(side.xz, side.yw, ease.x).toVar()
        return mix(row.x, row.y, ease.y)
    }
    return vec3(channel(2), channel(12), channel(22)).div(511.5).sub(1.0)
}).setLayout({ name: 'starCellNoise', type: 'vec3', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

export const slopedNoise = /*@__PURE__*/ Fn(([at, salt]) => {
    const [near, far, f] = corners(at, salt)
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const rise = f.mul(float(1.0).sub(f)).mul(6.0).toVar()
    const part = (h) => vec4(h.shiftRight(uvec4(16))).div(32767.5).sub(1.0).toVar()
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

/* Each octave fades as its cells shrink from 3 art pixels to 1.2 */
export const grain = (from, seed, samples, time, cells, count, step, reach) => {
    const sum = float(0.0).toVar()
    const weight = float(0.5).toVar()
    const place = vec3(from).toVar()
    const wide = samples.mul(0.5).div(cells).toVar()
    const path = wrappedDrift(time, 1, reach, step).toVar()
    Loop(7, ({ i: octave }) => {
        const seen = smoothstep(1.2, 3.0, wide).mul(clamp(count.sub(float(octave)), 0.0, 1.0)).toVar()
        If(seen.lessThanEqual(0.0), () => { Break() })
        const way = float(1.0).sub(mod(float(octave), 2.0).mul(2.0))
        sum.addAssign(swing(place.add(path.mul(way)), salted(seed, step).add(uint(octave))).mul(weight).mul(seen))
        place.assign(askew(place).mul(2.13).add(3.1))
        wide.divAssign(2.13)
        weight.mulAssign(0.55)
    })
    return sum
}
