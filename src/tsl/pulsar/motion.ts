import type { PulsarKnobs, PulsarSpec } from './spec'

// Degrees a beam can miss the viewer by before its pulse fades
const NEAR_MISS = 35
// Turns
const ATTACK = 0.07
const DECAY = 0.22
// The most poses one exposure blends, and the turn between two of them, in radians
export const MOST_SAMPLES = 12
const SAMPLE_TURN = 0.2
const PULSE_STEPS = 64
// Seconds a live frame and a still stay open
export const LIVE_EXPOSURE = 1 / 60
// Seconds the live field takes to loop: a divisor of PHASE_WRAP in main.ts, so the wrap never shows
export const LIVE_LOOP = 12.5

/* Whole turns per loop, so it closes; slower than one turn a loop, the loop stretches to one turn. Negative reverses; 0 holds still. */
export const loopOf = (hertz: number, seconds: number): { turns: number, seconds: number } => {
    if (!(Math.abs(hertz) > 0)) return { turns: 0, seconds }
    const turns = Math.round(hertz * seconds)
    return turns !== 0 ? { turns, seconds } : { turns: Math.sign(hertz), seconds: 1 / Math.abs(hertz) }
}

// Seconds, also a divisor of PHASE_WRAP
export const CALM_LOOP = 25
/* For reduced motion */
export const calmed = <T extends PulsarKnobs>(spec: T): T => ({ ...spec, spin: Math.min(spec.spin, 1 / CALM_LOOP), pulse: spec.pulse * 0.25, arcs: 0 })

type V3 = readonly [number, number, number]
type Frame = readonly [V3, V3, V3]
export interface Pose {
    // x, y, z axes in view space; y runs through the poles
    magnetic: Frame
    // y is the spin axis
    star: Frame
}
export interface Exposure {
    // Poses at the edges between samples, so one more than `samples`
    poses: Pose[]
    samples: number
    // Both 0–1, averaged over the exposure
    pulse: number
    flare: number
    whole: boolean
}

const radians = (degrees: number): number => degrees * Math.PI / 180
const smooth = (from: number, to: number, value: number): number => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

const beat = (turn: number): number => {
    const away = turn - Math.round(turn)
    return smooth(0, 1, away < 0 ? 1 + away / ATTACK : 1 - away / DECAY)
}

/* At Pivot 0, a beam is nearest the viewer when a turn starts. `spun` may run past 1. */
const poseAt = (spec: PulsarSpec, spun: number): Pose & { pulse: number, flare: number } => {
    const turn = spec.pivot % 360 === 0 ? spun : spun + spec.pivot % 360 / 360
    // Negative: a rising phase slides the near side left, as on every type
    const [tip, roll, lean, angle] = [radians(spec.tip), radians(spec.roll), radians(spec.lean), -(turn - Math.floor(turn)) * 2 * Math.PI]
    const toView = ([x, y, z]: V3): V3 => {
        const [spunX, spunZ] = [x * Math.cos(angle) + z * Math.sin(angle), z * Math.cos(angle) - x * Math.sin(angle)]
        const [up, near] = [y * Math.cos(tip) - spunZ * Math.sin(tip), y * Math.sin(tip) + spunZ * Math.cos(tip)]
        return [spunX * Math.cos(roll) + up * Math.sin(roll), up * Math.cos(roll) - spunX * Math.sin(roll), near]
    }
    const poles = toView([0, Math.cos(lean), Math.sin(lean)])
    const strength = (miss: number): number => Math.exp(-((miss / NEAR_MISS) ** 2))
    const [first, second] = [strength(90 - spec.tip - spec.lean), strength(90 + spec.tip - spec.lean)]
    return {
        magnetic: [toView([1, 0, 0]), poles, toView([0, -Math.sin(lean), Math.cos(lean)])],
        star: [toView([1, 0, 0]), toView([0, 1, 0]), toView([0, 0, 1])],
        pulse: Math.max(beat(turn) * first, beat(turn + 0.5) * second) / Math.max(first, second),
        flare: smooth(0.82, 0.995, Math.abs(poles[2])),
    }
}

/* Blends the pulsar over the `open` turns it makes while the frame is open, like a long exposure */
export const exposureOf = (spec: PulsarSpec, turn: number, open: number): Exposure => {
    // A whole turn holds every pose, so a longer exposure looks the same and holds still
    const whole = open >= 1
    const at = (share: number): number => (whole ? 0 : turn) + Math.min(1, open) * (share - 0.5)
    const samples = Math.max(1, Math.min(MOST_SAMPLES, Math.ceil(Math.min(1, open) * 2 * Math.PI / SAMPLE_TURN)))
    if (samples === 1) {
        const pose = poseAt(spec, turn)
        return { poses: [pose, pose], samples, pulse: pose.pulse, flare: pose.flare, whole }
    }
    const poses = Array.from({ length: samples + 1 }, (_, i) => poseAt(spec, at(i / samples)))
    let [pulse, flare] = [0, 0]
    for (let i = 0; i < PULSE_STEPS; i += 1) {
        const pose = poseAt(spec, at((i + 0.5) / PULSE_STEPS))
        pulse += pose.pulse / PULSE_STEPS
        flare += pose.flare / PULSE_STEPS
    }
    return { poses, samples, pulse, flare, whole }
}

/* One unit of `phase` plays in `seconds`; each frame stays open `shutter` seconds */
export const loopExposure = (spec: PulsarSpec, phase: number, seconds: number, shutter: number): Exposure => {
    const loop = loopOf(spec.spin, seconds)
    return exposureOf(spec, phase * loop.turns, Math.abs(loop.turns) / seconds * shutter)
}

export const liveExposure = (spec: PulsarSpec, seconds: number): Exposure =>
    exposureOf(spec, seconds * spec.spin, Math.abs(spec.spin) * LIVE_EXPOSURE)
