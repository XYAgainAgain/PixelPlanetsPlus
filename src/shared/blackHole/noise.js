import { Fn, dot, float, floor, int, mod, uint, uvec4, vec2, vec4 } from 'three/tsl'

const X = 0x9E3779B1
const Y = 0x85EBCA77
const SALT = 0x27D4EB2F

// One round is as even as two here, and saves a tenth of the hole's cost
const scramble = (h) => {
    h.assign(h.bitXor(h.shiftRight(uvec4(15))).mul(uvec4(0x2C1B3C6D)))
    h.assign(h.bitXor(h.shiftRight(uvec4(15))))
}
const both = (h, share) => vec2(dot(vec4(h.shiftRight(uvec4(16))), share), dot(vec4(h.bitAnd(uvec4(0xFFFF))), share)).div(65536)

export const wrapNoise = /*@__PURE__*/ Fn(([at, wrap, salt]) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(f.mul(-2.0).add(3.0)).toVar()
    const ends = mod(vec4(cell, cell.add(1.0)), vec4(wrap, wrap)).toVar()
    const x0 = uint(int(ends.x)).mul(uint(X)), x1 = uint(int(ends.z)).mul(uint(X))
    const y0 = uint(int(ends.y)).mul(uint(Y)), y1 = uint(int(ends.w)).mul(uint(Y))
    const h = uvec4(x0, x1, x0, x1).bitXor(uvec4(y0, y0, y1, y1)).bitXor(uvec4(salt.mul(uint(SALT)))).toVar()
    scramble(h)
    const share = vec4(ease.x.oneMinus(), ease.x, ease.x.oneMinus(), ease.x)
        .mul(vec4(ease.y.oneMinus(), ease.y.oneMinus(), ease.y, ease.y)).toVar()
    return both(h, share)
}).setLayout({ name: 'holeNoise', type: 'vec2', inputs: [{ name: 'at', type: 'vec2' }, { name: 'wrap', type: 'vec2' }, { name: 'salt', type: 'uint' }] })

export const saltOf = (n) => (typeof n === 'number' ? uint(Math.imul(n, SALT) >>> 0) : n.mul(uint(SALT)))

export const wrapPair = /*@__PURE__*/ Fn(([x, row, wrap, salts, weights]) => {
    const line = floor(row).toVar()
    const g = row.sub(line).toVar()
    const rise = g.mul(g).mul(g.mul(-2.0).add(3.0)).toVar()
    const y0 = uint(int(line)).mul(uint(Y)).toVar()
    const y1 = y0.add(uint(Y)).toVar()
    const cell = floor(x).toVar()
    const f = x.sub(cell).toVar()
    const ease = f.mul(f).mul(f.mul(-2.0).add(3.0)).toVar()
    const ends = mod(vec4(cell, cell.add(1.0)), float(wrap)).toVar()
    const layer = (x0, x1, salt, part) => {
        const [a, b] = [uint(int(x0)).mul(uint(X)), uint(int(x1)).mul(uint(X))]
        const h = uvec4(a, b, a, b).bitXor(uvec4(y0, y0, y1, y1)).bitXor(uvec4(salt)).toVar()
        scramble(h)
        return both(h, vec4(part.oneMinus(), part, part.oneMinus(), part).mul(vec4(rise.oneMinus(), rise.oneMinus(), rise, rise)).toVar()).sub(0.5)
    }
    return layer(ends.x, ends.z, salts.x, ease.x).mul(weights.x).add(layer(ends.y, ends.w, salts.y, ease.y).mul(weights.y))
}).setLayout({ name: 'holePair', type: 'vec2', inputs: [{ name: 'x', type: 'vec2' }, { name: 'row', type: 'float' }, { name: 'wrap', type: 'float' }, { name: 'salts', type: 'uvec2' }, { name: 'weights', type: 'vec2' }] })
