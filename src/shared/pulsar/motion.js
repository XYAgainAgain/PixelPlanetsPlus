// Degrees
const NEAR_MISS = 35
// Turns
const ATTACK = 0.07
const DECAY = 0.22
export const MOST_SAMPLES = 12
// Radians between two poses
const SAMPLE_TURN = 0.2
const PULSE_STEPS = 64
export const LIVE_EXPOSURE = 1 / 60
export const SHUTTER = 240
// Must divide PHASE_WRAP in PPP's main.ts, so the wrap never shows
export const LIVE_LOOP = 12.5

export const loopOf = (hertz, seconds) => {
    if (!(Math.abs(hertz) > 0)) return { turns: 0, seconds }
    const turns = Math.round(hertz * seconds)
    return turns !== 0 ? { turns, seconds } : { turns: Math.sign(hertz), seconds: 1 / Math.abs(hertz) }
}

// Must also divide PHASE_WRAP
export const CALM_LOOP = 25
export const calmed = (spec) => ({ ...spec, spin: Math.min(spec.spin, 1 / CALM_LOOP), pulse: spec.pulse * 0.25, arcs: 0, sweeps: 0 })

const radians = (degrees) => degrees * Math.PI / 180
const smooth = (from, to, value) => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

const beat = (turn) => {
    const away = turn - Math.round(turn)
    return smooth(0, 1, away < 0 ? 1 + away / ATTACK : 1 - away / DECAY)
}

/* At Pivot 0, a beam is nearest +z when a turn starts */
const poseAt = (spec, spun, eye) => {
    const turn = spec.pivot % 360 === 0 ? spun : spun + spec.pivot % 360 / 360
    // Negative: the near side slides left, as on every type
    const [tip, roll, lean, angle] = [radians(eye ? 0 : spec.tip), radians(eye ? 0 : spec.roll), radians(spec.lean), -(turn - Math.floor(turn)) * 2 * Math.PI]
    const toView = ([x, y, z]) => {
        const [spunX, spunZ] = [x * Math.cos(angle) + z * Math.sin(angle), z * Math.cos(angle) - x * Math.sin(angle)]
        const [up, near] = [y * Math.cos(tip) - spunZ * Math.sin(tip), y * Math.sin(tip) + spunZ * Math.cos(tip)]
        return [spunX * Math.cos(roll) + up * Math.sin(roll), up * Math.cos(roll) - spunX * Math.sin(roll), near]
    }
    const poles = toView([0, Math.cos(lean), Math.sin(lean)])
    // An eye at this height and turn sees what PPP's eye sees with the star tipped
    const height = eye ? Math.asin(Math.min(1, Math.max(-1, eye[1]))) * 180 / Math.PI : spec.tip
    const seen = eye ? turn + Math.atan2(eye[0], eye[2]) / (2 * Math.PI) : turn
    const facing = eye ? poles[0] * eye[0] + poles[1] * eye[1] + poles[2] * eye[2] : poles[2]
    const strength = (miss) => Math.exp(-((miss / NEAR_MISS) ** 2))
    const [first, second] = [strength(90 - height - spec.lean), strength(90 + height - spec.lean)]
    return {
        magnetic: [toView([1, 0, 0]), poles, toView([0, -Math.sin(lean), Math.cos(lean)])],
        star: [toView([1, 0, 0]), toView([0, 1, 0]), toView([0, 0, 1])],
        pulse: Math.max(beat(seen) * first, beat(seen + 0.5) * second) / Math.max(first, second),
        flare: smooth(0.82, 0.995, Math.abs(facing)),
    }
}

export const exposureOf = (spec, turn, open, eye) => {
    // A whole turn holds every pose, so a longer exposure looks the same
    const whole = open >= 1
    const at = (share) => (whole ? 0 : turn) + Math.min(1, open) * (share - 0.5)
    const samples = Math.max(1, Math.min(MOST_SAMPLES, Math.ceil(Math.min(1, open) * 2 * Math.PI / SAMPLE_TURN)))
    if (samples === 1) {
        const pose = poseAt(spec, turn, eye)
        return { poses: [pose, pose], samples, pulse: pose.pulse, flare: pose.flare, whole }
    }
    const poses = Array.from({ length: samples + 1 }, (_, i) => poseAt(spec, at(i / samples), eye))
    let [pulse, flare] = [0, 0]
    for (let i = 0; i < PULSE_STEPS; i += 1) {
        const pose = poseAt(spec, at((i + 0.5) / PULSE_STEPS), eye)
        pulse += pose.pulse / PULSE_STEPS
        flare += pose.flare / PULSE_STEPS
    }
    return { poses, samples, pulse, flare, whole }
}

// The setting that keeps a frame open for exactly as long as it lasts
const WHOLE_FRAME = LIVE_EXPOSURE * SHUTTER
export const openFor = ({ shutter }, frame) => (shutter > WHOLE_FRAME ? Math.max(frame, shutter / SHUTTER) : frame * shutter / WHOLE_FRAME)
export const loopExposure = (spec, phase, seconds, frame, eye) => {
    const loop = loopOf(spec.spin, seconds)
    return exposureOf(spec, phase * loop.turns, Math.abs(loop.turns) / seconds * openFor(spec, frame), eye)
}

export const liveExposure = (spec, seconds, eye) =>
    exposureOf(spec, seconds * spec.spin, Math.abs(spec.spin) * spec.shutter / SHUTTER, eye)
