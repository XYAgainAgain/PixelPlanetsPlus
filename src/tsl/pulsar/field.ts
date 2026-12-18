import { createRng, deriveSeed, type Rng } from '../../rng'
import { tubeOf, type PulsarKnobs } from './spec'
import type { Strokes } from './strokes'

export const MOST_LINES = 12000
export const MOST_ARCS = 900

const THREAD = 0.009
const TAU = 2 * Math.PI

type Point = [number, number, number]
type Seeded = PulsarKnobs & { readonly seed: number }
const around = (angle: number, out: number, up: number): Point => [Math.cos(angle) * out, up, Math.sin(angle) * out]

/* Distance from the star is reach × sin² of the angle from the pole. Twist winds one foot around the pole. */
const dipole = (spec: PulsarKnobs, rng: Rng, strokes: Strokes): void => {
    const shells = 1 + Math.round(spec.field * 2) + (spec.thickness > 0.5 ? 1 : 0)
    const perShell = 5 + Math.round(spec.field * 7)
    const wind = spec.twist * Math.PI * 1.1
    const pieces = 44
    for (let shell = 0; shell < shells; shell += 1) {
        const reach = Math.max(spec.star * 1.5, spec.size * (1 - shell * (0.1 + 0.24 * spec.thickness)))
        const foot = Math.asin(Math.sqrt(Math.min(1, spec.star * 0.9 / reach)))
        const offset = shell * 0.5 + rng.next() * 0.3
        for (let i = 0; i < perShell; i += 1) {
            const heading = (i + offset + (rng.next() - 0.5) * 0.25) / perShell * TAU
            const stretch = reach * (1 + (rng.next() - 0.5) * 0.12)
            const points: number[] = []
            for (let k = 0; k <= pieces; k += 1) {
                const angle = foot + (Math.PI - 2 * foot) * k / pieces
                const away = stretch * Math.sin(angle) ** 2
                points.push(...around(heading + wind * (k / pieces - 0.5), away * Math.sin(angle), away * Math.cos(angle)))
            }
            strokes.add(points, 0, 0.9 + spec.field * 0.6 - shell * 0.1, rng.next(), THREAD * (1 - shell * 0.15))
        }
    }
}

const coil = (spec: PulsarKnobs, rng: Rng, strokes: Strokes): void => {
    const { ring, tube } = tubeOf(spec)
    const hoops = 10 + Math.round(spec.field * 20)
    // Whole hoops, so a wound coil closes
    const slip = Math.round(spec.twist * hoops * 0.4)
    const pieces = 36
    for (let i = 0; i < hoops; i += 1) {
        const points: number[] = []
        for (let k = 0; k <= pieces; k += 1) {
            const turn = k / pieces * TAU
            points.push(...around((i + slip * k / pieces) / hoops * TAU, ring + Math.cos(turn) * tube, Math.sin(turn) * tube))
        }
        strokes.add(points, 0, 0.9 + 0.6 * spec.field, i * 3 % hoops / hoops + rng.next() * 0.1, THREAD)
    }
}

/* Aizawa attractor; adds and multiplies only, so every browser gets the same trails. Half run upside down: it has one jet, a pulsar two. */
const attractor = (spec: PulsarKnobs, rng: Rng, strokes: Strokes): void => {
    const trails = 16 + Math.round(spec.field * 30)
    const length = 260
    const dt = 0.011
    const scale = spec.size / 1.5
    const squash = 0.75 + 0.5 * spec.thickness
    for (let i = 0; i < trails; i += 1) {
        let [x, y, z] = [0.1 + rng.next() * 0.6, rng.next() * 0.4 - 0.2, rng.next() * 0.8]
        const flip = i % 2 ? 1 : -1
        const warm = 600 + Math.floor(rng.next() * 900)
        const points: number[] = []
        for (let step = 0; step <= warm + length; step += 1) {
            if (step >= warm && (step - warm) % 2 === 0) points.push(x * scale, (z - 0.6) * scale * squash * flip, y * scale)
            const [dx, dy, dz] = [
                (z - 0.7) * x - 3.5 * y, 3.5 * x + (z - 0.7) * y,
                0.6 + 0.95 * z - z * z * z / 3 - (x * x + y * y) * (1 + 0.25 * z) + 0.1 * z * x * x * x,
            ]
            x += dx * dt
            y += dy * dt
            z += dz * dt
        }
        strokes.add(points, 0, 1.0 + spec.field * 0.6, rng.next(), THREAD * 0.8)
    }
}

export const buildField = (spec: Seeded, strokes: Strokes): void => {
    strokes.clear()
    const rng = createRng(deriveSeed(spec.seed, 32))
    if (spec.field > 0) {
        if (spec.style === 'lines') dipole(spec, rng, strokes)
        if (spec.style === 'coil') coil(spec, rng, strokes)
        if (spec.style === 'attractor') attractor(spec, rng, strokes)
    }
    strokes.send()
}

const MOST_SLOTS = 16
const LIT = 0.62

const jagged = (pieces: number, wander: number, shape: Rng, at: (t: number) => Point): number[] => {
    const drift: Point = [0, 0, 0]
    const points: number[] = []
    for (let k = 0; k <= pieces; k += 1) {
        const spot = at(k / pieces)
        for (const axis of [0, 1, 2] as const) {
            if (k > 0) drift[axis] = drift[axis] * 0.5 + (shape.next() - 0.5) * wander
            points.push(spot[axis] + drift[axis])
        }
    }
    return points
}

/* A function of phase alone: each slot strikes a whole number of times per loop */
export const buildArcs = (spec: Seeded, phase: number, pulse: number, strokes: Strokes): void => {
    strokes.clear()
    const slots = Math.round(spec.arcs * MOST_SLOTS)
    const { ring, tube } = tubeOf(spec)
    const wander = (0.07 + 0.04 * spec.arcs) * spec.size
    const skin = (heading: number, turn: number, raise: number): Point =>
        around(heading, Math.max(ring + Math.cos(turn) * tube * raise, spec.star), Math.sin(turn) * tube * raise)
    for (let slot = 0; slot < slots; slot += 1) {
        const fixed = createRng(deriveSeed(spec.seed, 500 + slot))
        const strikes = 9 + Math.floor(fixed.next() * 6)
        const at = (phase % 1 * strikes + fixed.next()) % strikes
        const strike = Math.floor(at)
        const age = (at - strike) / LIT
        if (age >= 1) continue
        const key = slot * 64 + strike
        const rng = createRng(deriveSeed(spec.seed, 10000 + key))
        const shape = createRng(deriveSeed(spec.seed, 50000 + key * 2 + Math.floor(age * 2)))
        const heading = rng.next() * TAU
        const up = rng.next() < 0.5 ? 1 : -1
        const reach = rng.next()
        const turn = rng.next() * TAU
        const climb = rng.next() - 0.5
        // Out of a polar cap over the field, or around the skin
        const points = rng.next() < 0.5
            ? jagged(15, wander, shape, (t) => (t < 0.05 ? around(heading, spec.star * 0.35, spec.star * 0.92 * up)
                : skin(heading + t * climb, Math.PI * (1 - (0.25 + 0.75 * reach) * t) * up, 1.04)))
            : jagged(18, wander, shape, (t) => skin(heading + (0.5 + 1.1 * reach) * t, turn + climb * 1.8 * t, 1.05 + 0.25 * Math.sin(Math.PI * t) * spec.arcs))
        const fade = Math.min(1, age * 8) * (1 - age * age)
        const light = (0.55 + 1.1 * fade) * (0.85 + 0.3 * pulse)
        strokes.add(points, light, 0, 0, THREAD * (0.8 + 0.6 * fade))
        const start = Math.floor(points.length / 3 * (0.25 + rng.next() * 0.35)) * 3
        const root = points.slice(start, start + 3) as Point
        const tip = root.map((value) => value * 1.12 + (rng.next() - 0.5) * 0.36 * spec.size) as Point
        strokes.add(jagged(8, wander * 0.8, shape, (t) => [0, 1, 2].map((axis) => root[axis]! + (tip[axis]! - root[axis]!) * t) as Point), light * 0.62, 0, 0, THREAD * 0.6)
    }
    strokes.send()
}
