import { Fn, floor, int, mix, uint, uvec3, uvec4, vec3, vec4 } from 'three/tsl'

const X = 0x9E3779B1
const Y = 0x85EBCA77
const Z = 0xC2B2AE3D
const SALT = 0x27D4EB2F

// A power of two, so the wrap is exact on every GPU
export const PERIOD = 16

/* In integer math so every backend agrees */
const noiseOf = (at, salt, mask) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const layer = (z) => uint(int(z)).bitAnd(mask).mul(uint(Z))
    const low = uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(0)).mul(uvec3(X, Y, 0)).toVar()
    const high = low.add(uvec3(X, Y, 0)).toVar()
    const plane = uvec4(low.x, high.x, low.x, high.x).bitXor(uvec4(low.y, low.y, high.y, high.y)).bitXor(uvec4(salt.mul(uint(SALT)))).toVar()
    const corners = (z) => {
        const h = plane.bitXor(uvec4(z)).toVar()
        h.assign(h.bitXor(h.shiftRight(uvec4(15))).mul(uvec4(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(uvec4(12))).mul(uvec4(0x297A2D39)))
        return vec4(h.bitXor(h.shiftRight(uvec4(15))).shiftRight(uvec4(16))).toVar()
    }
    const side = mix(corners(layer(cell.z)), corners(layer(cell.z.add(1.0))), ease.z).toVar()
    const row = mix(side.xz, side.yw, ease.x).toVar()
    return mix(row.x, row.y, ease.y).div(65536)
}
export const loopNoise = /*@__PURE__*/ Fn(([at, salt]) => noiseOf(at, salt, uint(PERIOD - 1))).setLayout({ name: 'pulsarNoise', type: 'float', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

export const swing = (at, salt) => loopNoise(at, salt).mul(2.0).sub(1.0)

const wrappedNoise = /*@__PURE__*/ Fn(([at, salt, period]) => noiseOf(at, salt, period.sub(uint(1)))).setLayout({
    name: 'pulsarNoiseIn', type: 'float', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }, { name: 'period', type: 'uint' }],
})
export const swingIn = (at, salt, period) => wrappedNoise(at, salt, uint(period)).mul(2.0).sub(1.0)
