import { createRng, deriveSeed } from '../rng.js'
import { paletteOf } from './palette.js'

const wrap = (v) => v - Math.floor(v)
// Cycles, so that even a fresh layer trails a little
const YOUNGEST = 0.15

export const setPhase = (u, spec, phase) => {
    const p = wrap(phase)
    const { cycles, seed } = spec
    const layer = (offset) => {
        const at = p * cycles + offset
        const age = at - Math.floor(at)
        return { age: age + YOUNGEST, which: Math.floor(at) % cycles, weight: Math.sin(Math.PI * age) }
    }
    const [a, b] = [layer(0), layer(0.5)]
    u.phase.value = p
    u.ages.value.set(a.age, b.age, a.which, b.which)
    u.weights.value.set(a.weight, b.weight)
    u.armPhase.value = wrap(p * Math.max(Math.round(spec.armTurns * cycles), 1))
    u.jetFlow.value = p * Math.max(Math.round(spec.jetFlow * cycles), 1)
    const rng = createRng(deriveSeed(seed, 71))
    u.spots.forEach((spot, i) => {
        const [start, far, wide] = [rng.next(), rng.next(), rng.next()]
        const folds = 0.1 + 0.2 * i + 0.12 * far
        const turns = Math.max(Math.round(spec.orbit * Math.exp(-spec.shear * folds) * cycles), 1)
        spot.value.set(wrap(start + turns * p), folds, 0.05 + 0.035 * wide, i < spec.spots ? 1 - 0.16 * i : 0)
    })
}

export const setPose = (u, { tilt, tip, pivot }) => {
    const [t, p, v] = [tilt, tip, pivot].map((degrees) => degrees * Math.PI / 180)
    const [ct, st, cp, sp, cv, sv] = [Math.cos(t), Math.sin(t), Math.cos(p), Math.sin(p), Math.cos(v), Math.sin(v)]
    const right = [ct, st, 0]
    const pole = [-st * cp, ct * cp, sp]
    // pole × right, so a turn from ahead to across is counterclockwise around the pole
    const deep = [-pole[2] * right[1], pole[2] * right[0], pole[0] * right[1] - pole[1] * right[0]]
    u.pole.value.set(...pole)
    u.steep.value = Math.abs(sp)
    const until = (from, to) => { const far = Math.min(Math.max((Math.abs(sp) - from) / (to - from), 0), 1); return 1 - far * far * (3 - 2 * far) }
    u.edgeOn.value = until(0.06, 0.34)
    u.rim.value = until(0.07, 0.23)
    u.ahead.value.set(...right.map((c, i) => c * cv + deep[i] * sv))
    u.across.value.set(...right.map((c, i) => deep[i] * cv - c * sv))
}

export const setColors = (u, palette) => {
    const { disk, jet, ring } = paletteOf(palette)
    u.ringColor.value.set(...ring)
    disk.forEach((color, i) => u.disk.array[i].set(...color))
    jet.forEach((color, i) => u.jetRamp.array[i].set(...color))
}
