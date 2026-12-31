import { createRng, deriveSeed } from '../rng.js'

// Radians
const LEAN = 4 * Math.PI / 180

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => a.map((value) => value / Math.hypot(...a))

export const axisOf = ({ type, settings }, normals = []) => {
    const sum = normals.reduce((all, normal) => all.map((value, i) => value + (normal[1] < 0 ? -1 : 1) * normal[i]), [0, 0, 0])
    const axis = Math.hypot(...sum) > 1e-6 ? unit(sum) : [0, 1, 0]
    // A wide equator shows the slightest lean
    if (type === 'pulsar' || (settings.squash ?? 1) !== 1) return axis
    const { next } = createRng(deriveSeed(settings.seed, 301))
    const [off, turn] = [Math.tan(LEAN * Math.sqrt(next())), next() * 2 * Math.PI]
    const one = unit(cross(axis, Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
    const two = cross(axis, one)
    return unit(axis.map((value, i) => value + off * (Math.cos(turn) * one[i] + Math.sin(turn) * two[i])))
}
