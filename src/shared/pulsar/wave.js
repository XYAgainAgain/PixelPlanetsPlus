export const fraction = (value) => value - Math.floor(value)

const corner = (x, y, z, dx, dy, dz) => {
    let h = Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0x85EBCA77) ^ Math.imul(z, 0xC2B2AE3D)
    h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D)
    h = Math.imul(h ^ h >>> 12, 0x297A2D39)
    h ^= h >>> 15
    return ((h & 1023) / 511.5 - 1) * dx + ((h >>> 10 & 1023) / 511.5 - 1) * dy + ((h >>> 20 & 1023) / 511.5 - 1) * dz
}
const ease = (t) => t * t * (3 - 2 * t)
const mix = (a, b, t) => a + (b - a) * t

const wrapped = (cell, period) => (period ? (cell % period + period) % period : cell)

/* Doubles, so a long clock keeps its precision */
export const noise3 = (x, y, z, across = 0, along = 0) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    const [a, b, c] = [x - i, y - j, z - k]
    const [u, v, w] = [ease(a), ease(b), ease(c)]
    const at = (l, m, n) => corner(wrapped(i + l, across), wrapped(j + m, along), k + n, a - l, b - m, c - n)
    const row = (m, n) => mix(at(0, m, n), at(1, m, n), u)
    return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w)
}

export const closing = (rate, loop) => (loop ? Math.round(rate * loop) / loop : rate)
export const cellsIn = (rate, loop) => 2 ** Math.max(2, Math.min(12, Math.round(Math.log2(Math.max(1e-6, rate * loop)))))
