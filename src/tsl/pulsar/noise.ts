import type { Node } from 'three/webgpu'
import { Fn, floor, int, mix, uint, uvec3, uvec4, vec3, vec4 } from 'three/tsl'
import type { NF, NV3 } from '../common'

export type NU = Node<'uint'>

const X = 0x9E3779B1
const Y = 0x85EBCA77
const Z = 0xC2B2AE3D
const SALT = 0x27D4EB2F

// Cells along z before the noise repeats; a power of two, so the wrap is exact on every GPU
export const PERIOD = 16

// The bitwise operators take vectors, but their types only allow a single number.
const four = (value: Node<'uvec4'>): NU => value as unknown as NU
const every = (value: number): NU => four(uvec4(value))

/* 0–1 in integer math, so every backend agrees; moving whole periods along z is an exact loop */
export const loopNoise = Fn(([at, salt]: [NV3, NU]) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    const layer = (z: NF): NU => uint(int(z)).bitAnd(uint(PERIOD - 1)).mul(uint(Z))
    const low = uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(0)).mul(uvec3(X, Y, 0)).toVar()
    const high = low.add(uvec3(X, Y, 0)).toVar()
    const plane = four(uvec4(low.x, high.x, low.x, high.x)).bitXor(four(uvec4(low.y, low.y, high.y, high.y))).bitXor(four(uvec4(salt.mul(uint(SALT))))).toVar()
    const corners = (z: NU) => {
        const h = plane.bitXor(four(uvec4(z))).toVar()
        h.assign(h.bitXor(h.shiftRight(every(15))).mul(every(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(every(12))).mul(every(0x297A2D39)))
        return vec4(h.bitXor(h.shiftRight(every(15))).shiftRight(every(16))).toVar()
    }
    const side = mix(corners(layer(cell.z)), corners(layer(cell.z.add(1.0))), ease.z).toVar()
    const row = mix(side.xz, side.yw, ease.x).toVar()
    return mix(row.x, row.y, ease.y).div(65536) as NF
}).setLayout({ name: 'pulsarNoise', type: 'float', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

export const swing = (at: NV3, salt: NU): NF => (loopNoise(at, salt) as NF).mul(2.0).sub(1.0)
