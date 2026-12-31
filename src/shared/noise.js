import { Fn, float, floor, int, mix, uint, uvec3, uvec4, vec3, vec4 } from 'three/tsl'

const X = 0x9E3779B1
const Y = 0x85EBCA77
const Z = 0xC2B2AE3D
const SALT = 0x27D4EB2F

const lattice = (cell) => uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(int(cell.z))).mul(uvec3(X, Y, Z)).toVar()

/* Integer math, so every backend agrees */
export const hashCell = /*@__PURE__*/ Fn(([cell, salt]) => {
    const at = lattice(cell)
    const h = at.x.bitXor(at.y).bitXor(at.z).bitXor(salt.mul(uint(SALT))).toVar()
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2C1B3C6D)))
    h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297A2D39)))
    h.assign(h.bitXor(h.shiftRight(uint(15))))
    return vec4(
        vec3(float(h.bitAnd(uint(1023))), float(h.shiftRight(uint(10)).bitAnd(uint(1023))), float(h.shiftRight(uint(20)).bitAnd(uint(1023)))).div(1024),
        float(h.shiftRight(uint(31))).mul(2.0).sub(1.0),
    )
}).setLayout({ name: 'gasCell', type: 'vec4', inputs: [{ name: 'cell', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

/* Its hash is mirrored in star/parts.js */
export const solidNoise = /*@__PURE__*/ Fn(([at, salt]) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const low = lattice(cell)
    const high = low.add(uvec3(X, Y, Z)).toVar()
    const plane = uvec4(low.x, high.x, low.x, high.x).bitXor(uvec4(low.y, low.y, high.y, high.y)).bitXor(uvec4(salt.mul(uint(SALT)))).toVar()
    const corners = (z) => {
        const h = plane.bitXor(uvec4(z)).toVar()
        h.assign(h.bitXor(h.shiftRight(uvec4(15))).mul(uvec4(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(uvec4(12))).mul(uvec4(0x297A2D39)))
        return vec4(h.bitXor(h.shiftRight(uvec4(15))).shiftRight(uvec4(16))).toVar()
    }
    const side = mix(corners(low.z), corners(high.z), ease.z).toVar()
    const row = mix(side.xz, side.yw, ease.x).toVar()
    return mix(row.x, row.y, ease.y).div(65536)
}).setLayout({ name: 'gasNoise', type: 'float', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })
