import { Fn, floor, mix, mod, smoothstep, uint, uvec4, vec2, vec4 } from 'three/tsl'

// Cells per lap; the noise repeats after this many, so the flow closes
export const LAP = 16

const every = (value) => uvec4(value)
export const flowNoise = /*@__PURE__*/ Fn(([at, salt]) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(vec2(3.0).sub(f.mul(2.0))).toVar()
    const x0 = mod(cell.x, LAP).toVar()
    const x1 = mod(x0.add(1.0), LAP)
    const xs = uvec4(uint(x0), uint(x1), uint(x0), uint(x1)).mul(uvec4(0x9E3779B1))
    const y = cell.y.add(512.0).toVar()
    const ys = uvec4(uint(y), uint(y), uint(y.add(1.0)), uint(y.add(1.0))).mul(uvec4(0x85EBCA77))
    const h = xs.bitXor(ys).bitXor(uvec4(uint(salt).mul(uint(0x27D4EB2F)))).toVar()
    h.assign(h.bitXor(h.shiftRight(every(15))).mul(every(0x2C1B3C6D)))
    h.assign(h.bitXor(h.shiftRight(every(12))).mul(every(0x297A2D39)))
    const corners = vec4(h.bitXor(h.shiftRight(every(15))).shiftRight(every(16))).toVar()
    const row = mix(corners.xz, corners.yw, ease.x).toVar()
    return mix(row.x, row.y, ease.y).div(65536)
}).setLayout({ name: 'plasmaNoise', type: 'float', inputs: [{ name: 'at', type: 'vec2' }, { name: 'salt', type: 'float' }] })

export const SEEN_FROM = 0.46
export const headOn = (facing) => smoothstep(SEEN_FROM, 0.7, facing)

