const DEGREE = Math.PI / 180
const LEAN = 28 * DEGREE
export const POLE = [Math.sin(LEAN), Math.cos(LEAN), 0]

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const scaled = ([x, y, z], by) => [x * by, y * by, z * by]
export const shifted = ([x, y, z], by) => [x + by, y + by, z + by]
export const plus = (a, b, by = 1) => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by]
// One reciprocal, not three divisions: the last bit reaches the picture
export const unit = (a) => scaled(a, 1 / (Math.sqrt(dot(a, a)) || 1))

/* Mirrors salted in ../star/parts.js */
export const saltAt = (seed, step) => seed + step * 0x10001
/* Mirrors askew in ../star/parts.js */
export const askewAt = ([x, y, z]) => [0.64 * x + 0.48 * y - 0.6 * z, -0.6 * x + 0.8 * y, 0.48 * x + 0.36 * y + 0.8 * z]
/* Mirrors hashCell in ../noise.js, bit for bit */
export const cellAt = (x, y, z, salt) => {
    let h = Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0x85EBCA77) ^ Math.imul(z, 0xC2B2AE3D) ^ Math.imul(salt, 0x27D4EB2F)
    h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D)
    h = Math.imul(h ^ (h >>> 12), 0x297A2D39)
    h = (h ^ (h >>> 15)) >>> 0
    return [(h & 1023) / 1024, (h >>> 10 & 1023) / 1024, (h >>> 20 & 1023) / 1024, (h >>> 31) * 2 - 1]
}
export const cellVector = (x, y, z, salt) => cellAt(x, y, z, salt).slice(0, 3)
