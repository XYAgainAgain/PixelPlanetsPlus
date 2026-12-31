/* Free of three.js */
import { createRng, deriveSeed } from '../rng.js'
import { RANGES } from './spec.js'
import { closing, fraction } from './wave.js'

const TAU = 2 * Math.PI
// Seconds from one burst's cue to the next, in each lane; uneven, so that two lanes sometimes fire together
const LANES = [0.36, 0.55, 0.83]
export const MOST_BURSTS = LANES.length * RANGES.sweeps[1]
// Later sets run a little slower, so that no two keep time
const SLOWER = 0.17
// Seconds that the last glow takes to die, and that the next cue takes to cut it short
const AFTER = 0.6
const CUT = 0.15
const REST = 0.22
// Seconds, so that a still of the first moment has arcs in it
const AHEAD = 0.3
// Turns a second that the sets' sides creep around the star, and how far a burst's end strays from its side
const CREEP = 0.07
const STRAY = 0.3

const burstIn = (seconds, turn, { spin, seed, sweeps, sweepWidth, sweepLight }, loop, back, set, lane) => {
    const rate = Math.max(1e-3, Math.abs(spin))
    const way = spin < 0 ? -1 : 1
    const wanted = LANES[lane] * (1 + SLOWER * set) + 1.6 / rate
    const count = loop ? Math.max(1, Math.round(loop / wanted)) : 0
    const gap = loop ? loop / count : wanted
    const latest = Math.max(CUT, gap - 1.5 / rate - AFTER)
    // On a backward clock a glow dies before its cue, so each cell starts earlier by what the flight leaves free
    const early = back ? Math.max(0, gap - latest - 1.5 / rate) : 0
    const cell = Math.floor((seconds + early) / gap)
    const { next } = createRng(deriveSeed(deriveSeed(seed, 700 + set * 10 + lane), (count ? cell % count : cell) & 0xffff))
    const [fires, half] = [next() > REST, (1.1 + 0.45 * next()) * (0.4 + 1.2 * sweepWidth)]
    const height = Math.PI + (next() - 0.5) * 2 * Math.max(0.15, 1.7 - half)
    const light = (0.6 + 0.5 * next()) * 2 * sweepLight
    const into = seconds - cell * gap
    const age = into - next() * latest
    // It starts on a beam and flies for half a turn to a turn and a half, to end on its set's side
    const start = fraction(turn - way * rate * age + (next() < 0.5 ? 0.25 : 0.75))
    const side = cell * gap * closing(CREEP, loop) + set / sweeps + (next() - 0.5) * STRAY
    const span = 0.5 + fraction(way * (side - start) - 0.5)
    // Backward, the front is in the same place and leaves its light on the other side
    const since = back ? span / rate - age : age
    const shown = fires && since >= 0 && since < span / rate + AFTER
    return {
        start: (back ? start + way * span : start) * TAU, span: span * TAU, height, half, age: since,
        light: shown ? light * Math.min(1, (back ? into + early : gap - into) / CUT) : 0,
    }
}

// How far a newer burst dims an older one, which keeps the arcs from closing into a ring
const YIELD = 0.65
// Seconds until a new burst has the older ones' full place
const RISE = 0.08

export const burstsAt = (seconds, turn, spec, loop, back = false) => {
    const at = seconds + AHEAD
    const all = Array.from({ length: spec.sweeps * LANES.length }, (_, i) => burstIn(at, turn, spec, loop, back, Math.floor(i / LANES.length), i % LANES.length))
    return all.map((burst) => all.reduce((dimmed, other) => (
        other.light > 0 && other.age < burst.age ? { ...dimmed, light: dimmed.light * (1 - YIELD * Math.min(1, other.age / RISE)) } : dimmed
    ), burst))
}
