import { deriveSeed } from '../rng.js'
import { burstsAt } from './bursts.js'
import { wallOf } from './hourglass.js'
import { CALM_LOOP, LIVE_EXPOSURE, LIVE_LOOP, calmed, exposureOf, openFor } from './motion.js'
import { UPRIGHT } from './spec.js'
import { uniformsOf } from './uniforms.js'
import { cellsIn, closing, fraction } from './wave.js'
import { wobbleAt } from './wobble.js'

const TAU = 2 * Math.PI
// Noise cells a second along the beams
const FLOW = 0.64
// Laps a second of the field's slow drift, and of the lightning's strikes
const DRIFT = 0.04
const BOLTS = 0.32
// Radians, and turns a second: the field's slow sway
const SWAY = 0.08
const SWAY_RATE = 0.04
// Star radii along a wall
const ROOMY = 16
// Seconds, for a clock that never has to close
const LONG = 1000
// The wake below which the swooshes fade, so that they are dark where they change sides
const FAINT = 0.2

const degrees = (radians) => Math.round(radians * 180 / Math.PI * 1e5) / 1e5

export const specOf = ({ look, settings: { seed, lean, beamWidth, ...rest } }) => ({
    ...rest, ...look, lean: degrees(lean), beamWidth: degrees(beamWidth),
})
export const groupAngles = ({ pose }) => [pose.tip, 0, -pose.tilt]

export const flowAt = (spec, seconds, turn, rate, { calm = false, open = LIVE_EXPOSURE, loop, back = false, wake = 1 } = {}) => {
    const { seed, wobble, wobbleSpeed } = spec
    const way = spec.spin < 0 ? -1 : 1
    const heading = TAU * turn
    const span = loop ?? LONG
    const period = cellsIn(FLOW, span)
    const laps = Math.max(1, Math.round(BOLTS * span))
    const lap = seconds / span * laps
    return {
        sweep: [-Math.sin(heading), Math.cos(heading)], way, trail: back ? -way : way, wake, blur: TAU * Math.min(1, rate * open), rate: TAU * rate,
        flow: fraction(seconds / span) * period, period,
        // The field's lines drift; only the star, the beams, and the arcs turn at full speed
        drift: way * TAU * fraction(seconds * closing(DRIFT, loop)),
        bolts: { phase: fraction(lap), seed: deriveSeed(seed, 800 + (Math.floor(lap) % laps & 0xff)) },
        bursts: calm ? [] : burstsAt(seconds, turn, { ...spec, spin: way * rate }, loop, back).map((burst) => (wake < FAINT ? { ...burst, light: burst.light * wake / FAINT } : burst)),
        // In a small field, a full wobble would tear the funnels apart
        wave: wobbleAt(seconds, wallOf(spec), seed, { strength: wobble * Math.min(1, wallOf(spec) / ROOMY), speed: wobbleSpeed }, { calm, loop }),
        sway: calm ? 0 : SWAY * Math.sin(TAU * fraction(seconds * closing(SWAY_RATE, loop))),
    }
}

export const pulsarMoment = (entry, seconds, eye, { calm = false, open = LIVE_EXPOSURE, back = false } = {}) => {
    const { seed, spin } = entry.settings
    const whole = { ...specOf(entry), ...UPRIGHT, seed }
    const spec = calm ? calmed(whole) : whole
    const way = spin < 0 ? -1 : 1
    const rate = calm ? 1 / CALM_LOOP : Math.abs(spin)
    const turn = way * fraction(seconds * rate) + entry.pose.pivot / TAU
    const blur = Math.min(1, rate * openFor(spec, Math.max(open, LIVE_EXPOSURE)))
    // Up to this moment, so that each frame starts where the last one ended
    const exposure = exposureOf(spec, turn - (back ? -way : way) * blur / 2, blur, eye)
    return { ...uniformsOf(spec, seed, exposure, fraction(seconds / (calm ? CALM_LOOP : LIVE_LOOP))), ...flowAt(spec, seconds, turn, rate, { calm, open: blur / rate, back }), spec }
}
