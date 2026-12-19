import type { Node } from 'three/webgpu'
import { Fn, float, floor, int, mix, uint, uvec3, uvec4, vec3, vec4 } from 'three/tsl'
import type { NF, NV3 } from '../common'

export type NU = Node<'uint'>

const X = 0x9E3779B1
const Y = 0x85EBCA77
const Z = 0xC2B2AE3D
const SALT = 0x27D4EB2F

const lattice = (cell: NV3) => uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(int(cell.z))).mul(uvec3(X, Y, Z)).toVar()

/* Three values 0–1 for a cell, and a spin of −1 or 1. Whole-number math, so every browser and backend agrees. */
export const hashCell = Fn(([cell, salt]: [NV3, NU]) => {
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

// The bitwise operators take vectors, but their types only allow a single number.
const four = (value: Node<'uvec4'>): NU => value as unknown as NU
const every = (value: number): NU => four(uvec4(value))

/* Solid value noise, 0–1. Read on a sphere it has no seam, no poles, and nothing that repeats. */
export const solidNoise = Fn(([at, salt]: [NV3, NU]) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const low = lattice(cell)
    const high = low.add(uvec3(X, Y, Z)).toVar()
    const plane = four(uvec4(low.x, high.x, low.x, high.x)).bitXor(four(uvec4(low.y, low.y, high.y, high.y))).bitXor(four(uvec4(salt.mul(uint(SALT))))).toVar()
    const corners = (z: NU) => {
        const h = plane.bitXor(four(uvec4(z))).toVar()
        h.assign(h.bitXor(h.shiftRight(every(15))).mul(every(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(every(12))).mul(every(0x297A2D39)))
        return vec4(h.bitXor(h.shiftRight(every(15))).shiftRight(every(16))).toVar()
    }
    const side = mix(corners(low.z), corners(high.z), ease.z).toVar()
    const row = mix(side.xz, side.yw, ease.x).toVar()
    return mix(row.x, row.y, ease.y).div(65536) as NF
}).setLayout({ name: 'gasNoise', type: 'float', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })
