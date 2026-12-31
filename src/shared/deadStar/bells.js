import { atan, clamp, cos, dot, float, max, round, select, sin, smoothstep, vec3 } from 'three/tsl'
import { cellNoise, salted } from '../star/parts.js'
import { beat } from './parts.js'

const along = (at, axis) => dot(at, vec3(...axis))

/* Orthonormal: across, deep, and axis */
const FRAMES = [
    [[0.93, -0.37, 0.0], [0.133, 0.335, -0.935], [0.34, 0.87, 0.36]],
    [[0.77, 0.64, 0.0], [-0.397, 0.477, -0.782], [-0.5, 0.6, 0.62]],
]

export const bells = (at, seed, k, _samples, time) => {
    const bent = cellNoise(at.mul(1.2), salted(seed, 210)).toVar()
    // Whole petals around, so the pattern has no seam
    const lobes = max(round(k.cells.mul(1.6)), 2.0).toVar()
    const swell = beat(time, 1).toVar()
    const petals = ([across, deep, axis], start, row, swing) => {
        const [x, y] = [along(at, across).toVar(), along(at, deep).toVar()]
        const off = x.mul(x).add(y.mul(y)).toVar()
        // atan(0, 0) is undefined on some GPUs
        return swing(atan(y, select(off.lessThan(1e-6), float(1.0), x)).mul(lobes).add(start).toVar()).mul(sin(along(at, axis).mul(k.cells).mul(1.2).add(row))).mul(smoothstep(0.1, 0.9, off))
    }
    const first = petals(FRAMES[0], bent.x.mul(1.3), bent.y.mul(0.7), (around) => cos(around.sub(swell)).add(cos(around.add(swell)).mul(0.4)))
    const second = petals(FRAMES[1], bent.z.mul(1.3), bent.x.mul(0.7), (around) => cos(around).mul(sin(swell)).mul(0.55))
    const ring = first.add(second).toVar()
    const fine = clamp(float(k.octaves).sub(2.0).mul(0.2), 0.0, 1.0).mul(0.3)
    const slide = sin(along(at, [-2.6, 5.8, 2.3]).mul(k.cells).add(bent.x.mul(2.4)).add(beat(time, 2))).mul(fine).mul(ring)
    return { heat: max(ring, ring.mul(0.4)).mul(0.62).add(slide).add(0.31) }
}
