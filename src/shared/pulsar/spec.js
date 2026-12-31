import { createRng, deriveSeed } from '../rng.js'

export const STYLES = {
    plasma: { label: 'Plasma', about: 'Currents crackling through the closed field, bursting out of the polar caps' },
    lines: { label: 'Field Lines', about: 'Dipole loops from pole to pole, lit by pulses that run along them' },
    coil: { label: 'Poloidal Loops', about: 'Loops wound around the field\'s ring, lit by pulses that run along them' },
    attractor: { label: 'Strange Attractor', about: 'Chaotic trails around the star, with a jet through it' },
    streamers: { label: 'Streamers', about: 'Open lines that flare away from the poles, with pulses that dissolve past the rim' },
}
export const STYLE_IDS = Object.keys(STYLES)

export const BEAMS = {
    cones: { label: 'Cones', about: 'Two straight beams' },
    hourglass: { label: 'Hourglass', about: 'Two beams that hug the inside of the field and flare into trumpets' },
}
export const BEAM_IDS = Object.keys(BEAMS)

export const SLOTS = [
    'White core', 'Star', 'Star shade', 'Halo', 'Beam', 'Beam middle', 'Beam deep', 'Field', 'Field middle', 'Field deep', 'Spark',
]

export const UPRIGHT = { tip: 0, roll: 0, pivot: 0 }

export const RANGES = {
    spin: [0.1, 1500, 0.01],
    lean: [0, 90, 1],
    field: [0, 1, 0.01],
    size: [0.25, 0.9, 0.01],
    thickness: [0, 1, 0.01],
    twist: [0, 1, 0.01],
    arcs: [0, 1, 0.01],
    beamWidth: [4, 40, 1],
    beamLength: [0, 1, 0.01],
    grain: [0, 1, 0.01],
    star: [0.02, 0.24, 0.005],
    pulse: [0, 1, 0.01],
    glow: [0, 1, 0.01],
    wobble: [0, 2, 0.01],
    wobbleSpeed: [0, 3, 0.01],
    sweeps: [0, 3, 1],
    sweepWidth: [0, 1, 0.01],
    sweepLight: [0, 1, 0.01],
    shutter: [0, 24, 1],
}
export const NUMBER_KNOBS = Object.keys(RANGES)

export const UNITS = {
    spin: 100, lean: 1, field: 100, size: 100, thickness: 100, twist: 100, arcs: 100,
    beamWidth: 1, beamLength: 100, grain: 100, star: 1000, pulse: 100,
    glow: 100, wobble: 100, wobbleSpeed: 100, sweeps: 1, sweepWidth: 100, sweepLight: 100, shutter: 1,
}

/* + 0 drops a negative zero */
export const snapKnob = (key, value) => {
    const [low, high] = RANGES[key]
    return Math.min(high, Math.max(low, Math.round(value * UNITS[key]) / UNITS[key])) + 0
}

const LONGEST_BEAM = 1.4
export const beamLengthOf = (spec) => spec.star + spec.beamLength * (LONGEST_BEAM - spec.star)
export const beamShapeOf = (spec) => ({
    star: spec.star, length: beamLengthOf(spec), foot: spec.star * 0.22 + spec.beamWidth * 0.0006, spread: Math.tan(spec.beamWidth * Math.PI / 360),
})

const [SLOWEST, FASTEST] = RANGES.spin
const SPIN_STEPS = 1000
export const hertzAt = (position) => {
    const hertz = SLOWEST * (FASTEST / SLOWEST) ** (position / SPIN_STEPS)
    const digits = 10 ** (Math.floor(Math.log10(hertz)) - 1)
    return snapKnob('spin', Math.round(hertz / digits) * digits)
}
export const spinPosition = (hertz) => Math.round(SPIN_STEPS * Math.log(hertz / SLOWEST) / Math.log(FASTEST / SLOWEST))

export const tubeOf = ({ size, thickness }) => {
    const share = 0.12 + 0.87 * thickness
    const ring = size / (1 + share)
    return { ring, tube: ring * share }
}

const channel = (value) => {
    const clamped = Math.min(1, Math.max(0, value))
    const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
    return Math.round(encoded * 255).toString(16).padStart(2, '0')
}
const oklch = (light, chroma, hue) => {
    const a = chroma * Math.cos(hue * Math.PI / 180)
    const b = chroma * Math.sin(hue * Math.PI / 180)
    const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3
    return `#${channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}${channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)}${channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)}`
}

const toward = (hue, target, share) => hue + (((target - hue) % 360 + 540) % 360 - 180) * share
export const schemeOf = (star, beam, field, vivid = 1) => [
    oklch(0.985, 0.02, star),
    oklch(0.89, 0.09 * vivid, star),
    oklch(0.74, 0.15 * vivid, toward(star, 290, 0.12)),
    oklch(0.43, 0.14 * vivid, toward(star, 290, 0.25)),
    oklch(0.9, 0.1 * vivid, beam),
    oklch(0.68, 0.16 * vivid, toward(beam, 285, 0.15)),
    oklch(0.38, 0.12 * vivid, toward(beam, 285, 0.35)),
    oklch(0.82, 0.16 * vivid, field),
    oklch(0.58, 0.19 * vivid, toward(field, 285, 0.15)),
    oklch(0.32, 0.12 * vivid, toward(field, 285, 0.3)),
    oklch(0.96, 0.07 * vivid, toward(field, beam, 0.5)),
]

export const COLOR_SETS = {
    lighthouse: { label: 'Lighthouse', colors: schemeOf(215, 215, 305) },
    stormglass: { label: 'Stormglass', colors: schemeOf(230, 235, 245, 0.85) },
    magnetar: { label: 'Magnetar', colors: schemeOf(85, 25, 345, 1.1) },
    aurora: { label: 'Aurora', colors: schemeOf(190, 160, 290) },
    candy: { label: 'Candy', colors: schemeOf(340, 350, 200) },
    ember: { label: 'Ember', colors: schemeOf(75, 60, 30) },
    absinthe: { label: 'Absinthe', colors: schemeOf(120, 130, 175) },
    ghost: { label: 'Ghost', colors: schemeOf(250, 250, 260, 0.25) },
    nj12: { label: 'NJ12', colors: ['#e3fcff', '#92d4ff', '#4496e1', '#093663', '#97d7ff', '#3b7dcf', '#12294f', '#64b3ff', '#2059b4', '#0b1e40', '#c4f2ff'] },
}

export const randomScheme = (next) => {
    const star = next() * 360
    const beam = star + (next() - 0.5) * 70
    const apart = 60 + next() * 120
    return schemeOf(star, beam, beam + (next() < 0.5 ? apart : -apart), 0.85 + next() * 0.25)
}

export const seededColors = (seed) => randomScheme(createRng(deriveSeed(seed, 41)).next)

const PLAIN = { glow: 0.5, wobble: 1, wobbleSpeed: 1, sweeps: 0, sweepWidth: 0.5, sweepLight: 0.5, shutter: 4 }
export const DEFAULT_PULSAR = {
    style: 'plasma', beams: 'cones', spin: 1, lean: 24, field: 0.7, size: 0.6, thickness: 0.97, twist: 0, arcs: 0.6,
    beamWidth: 12, beamLength: 0.6, grain: 0.5, star: 0.11, pulse: 0.7, ...PLAIN,
}

const BASE = {
    style: 'plasma', beams: 'cones', spin: 1, lean: 40, tip: 18, roll: 0, field: 0.6, size: 0.5, thickness: 0.8, twist: 0, arcs: 0.4,
    beamWidth: 14, beamLength: 0.9, grain: 0.5, star: 0.12, pulse: 0.6, ...PLAIN,
}

const look = (seed, colors, knobs) => ({ seed, colors, knobs })

const LOOKS = {
    'Average Pulsar': look(12, COLOR_SETS.stormglass.colors, { style: 'plasma', spin: 1, lean: 24, tip: 22, field: 0.7, size: 0.6, thickness: 0.97, arcs: 0.6, beamWidth: 12, beamLength: 0.60, star: 0.11, pulse: 0.7 }),
    'Lighthouse': look(4, COLOR_SETS.ember.colors, { style: 'lines', spin: 0.5, lean: 68, tip: 10, roll: 8, field: 0.4, size: 0.36, thickness: 0.5, arcs: 0.1, beamWidth: 17, beamLength: 1, grain: 0.55, star: 0.095, pulse: 0.6 }),
    'NJ12': look(12, COLOR_SETS.nj12.colors, {
        style: 'streamers', beams: 'hourglass', spin: 4.2, lean: 25, tip: 0, field: 0.7, size: 0.76, thickness: 0.97, arcs: 0.25,
        beamWidth: 12, beamLength: 1, star: 0.025, pulse: 0.5, sweeps: 2, shutter: 8,
    }),
    'Down the Barrel': look(21, COLOR_SETS.aurora.colors, { style: 'plasma', spin: 1, lean: 38, tip: 48, field: 0.55, size: 0.62, thickness: 0.7, arcs: 0.5, beamWidth: 22, beamLength: 0.60, grain: 0.6, star: 0.12, pulse: 0.8 }),
    'Magnetar': look(66, COLOR_SETS.magnetar.colors, { style: 'lines', spin: 0.2, lean: 30, tip: 24, roll: 340, field: 1, size: 0.72, thickness: 0.75, twist: 0.8, arcs: 1, beamWidth: 8, beamLength: 0.51, grain: 1, star: 0.1, pulse: 1 }),
    'Night Light': look(8, COLOR_SETS.candy.colors, { style: 'coil', spin: 0.1, lean: 14, tip: 30, roll: 350, field: 0.35, size: 0.5, thickness: 0.35, arcs: 0, beamWidth: 20, beamLength: 0.43, grain: 0.2, star: 0.17, pulse: 0.25 }),
    'Tesla Coil': look(15, COLOR_SETS.lighthouse.colors, { style: 'coil', spin: 1, lean: 34, tip: 38, field: 0.8, size: 0.66, thickness: 0.42, twist: 0.45, arcs: 0.9, beamWidth: 9, beamLength: 0.57, star: 0.12, pulse: 0.7 }),
    'Strange Attractor': look(3, COLOR_SETS.absinthe.colors, { style: 'attractor', spin: 0.6, lean: 28, tip: 16, field: 0.75, size: 0.6, thickness: 0.6, arcs: 0.2, beamWidth: 7, beamLength: 0.64, star: 0.09, pulse: 0.6 }),
    'Grey Ghost': look(30, COLOR_SETS.ghost.colors, { style: 'lines', spin: 0.4, lean: 48, tip: 12, roll: 30, field: 0.5, size: 0.6, thickness: 0.9, arcs: 0.1, beamWidth: 28, beamLength: 0.54, grain: 0.8, star: 0.1, pulse: 0.5 }),
    'Sideways Siren': look(91, schemeOf(35, 20, 225, 1.1), { style: 'plasma', spin: 2, lean: 80, tip: 4, field: 0.6, size: 0.45, thickness: 0.55, arcs: 0.35, beamWidth: 18, beamLength: 0.62, grain: 0.5, star: 0.15, pulse: 0.9 }),
    'Millisecond Pulsar': look(77, COLOR_SETS.aurora.colors, { style: 'plasma', spin: 716, lean: 50, tip: 25, field: 0.5, size: 0.55, thickness: 0.8, arcs: 0.6, beamWidth: 10, beamLength: 1, grain: 0.6, star: 0.1, pulse: 0.8 }),
}
export const LOOK_NAMES = Object.keys(LOOKS)
// Seeds never roll the one pulsar with a name
const ROLLED = LOOK_NAMES.filter((name) => name !== 'NJ12')

const split = ({ tip, roll, ...knobs }) => ({ knobs, tip, roll })

export const lookOf = (name) => {
    const { seed, colors, knobs } = LOOKS[name]
    return { seed, colors, ...split({ ...BASE, ...knobs }) }
}

/* Turns a second, spread like those of real pulsars. A separate roll, so it moves nothing else about a seed. */
const seededSpin = (seed, slow) => {
    const { next } = createRng(deriveSeed(seed, 72))
    const [kind, at] = [next(), next()]
    const between = (low, high, curve = 1) => low * (high / low) ** (at ** curve)
    // Past about 60, the blurred cones hide the star, so few seeds go there
    const hertz = slow ? between(0.1, 0.5) : kind < 0.71 ? between(0.5, 10) : kind < 0.97 ? between(10, 100, 2.2) : between(100, 760)
    return hertzAt(spinPosition(hertz))
}

export const seededPulsarLook = (seed) => {
    const rng = createRng(deriveSeed(seed, 71)).next
    const spread = (amount) => (rng() * 2 - 1) * amount
    // A change to a weight gives most seeds another look
    const weight = (name) => name === 'Millisecond Pulsar' ? 0.4 : 1
    let pick = rng() * ROLLED.reduce((sum, name) => sum + weight(name), 0)
    const name = ROLLED.find((each) => (pick -= weight(each)) < 0) ?? ROLLED[0]
    const picked = lookOf(name)
    const base = { ...picked.knobs, tip: picked.tip, roll: picked.roll }
    const within = (key, value, low = RANGES[key][0], high = RANGES[key][1]) =>
        snapKnob(key, Math.min(high, Math.max(low, value)))
    // The spin rolls apart from the look, and the rolls after this one must stay in place
    rng()
    const degrees = (value, low, high) => Math.min(high, Math.max(low, Math.round(value))) + 0
    const rolled = split({
        style: base.style,
        beams: 'cones',
        spin: seededSpin(seed, name === 'Magnetar'),
        lean: within('lean', base.lean + Math.round(spread(10)), 8, 85),
        tip: degrees(base.tip + Math.round(spread(10)), -50, 55),
        roll: (Math.round(base.roll + spread(20)) + 360) % 360,
        field: within('field', base.field + spread(0.1), 0.25),
        size: within('size', base.size + spread(0.05), 0.32, 0.72),
        thickness: within('thickness', base.thickness + spread(0.1), 0.3),
        twist: within('twist', base.twist + (base.twist > 0 ? spread(0.12) : 0)),
        arcs: within('arcs', base.arcs + spread(0.15)),
        beamWidth: within('beamWidth', base.beamWidth + Math.round(spread(3)), 6, 30),
        beamLength: within('beamLength', base.beamLength + spread(0.08), 0.35),
        grain: within('grain', base.grain + spread(0.1)),
        star: within('star', base.star + spread(0.015), 0.08, 0.2),
        pulse: within('pulse', base.pulse + spread(0.1), 0.2),
    })
    // After every other roll, so that these never change the rest of a seed's pulsar
    const [flared, sweeping, streaming] = [rng() < 0.3, rng() < 0.35, rng() < 0.5]
    const [glow, wobble, wobbleSpeed, sweeps, sweepWidth, sweepLight] = Array.from({ length: 6 }, rng)
    return { ...rolled, knobs: {
        ...rolled.knobs, ...PLAIN,
        // A trumpet needs a field well past the star
        ...(flared && rolled.knobs.size > 5 * rolled.knobs.star && {
            beams: 'hourglass', glow: snapKnob('glow', 0.25 + 0.5 * glow), wobble: snapKnob('wobble', 0.4 + wobble), wobbleSpeed: snapKnob('wobbleSpeed', 0.5 + wobbleSpeed),
            ...(streaming && { style: 'streamers' }),
        }),
        ...(sweeping && { sweeps: sweeps < 0.6 ? 1 : 2, sweepWidth: snapKnob('sweepWidth', 0.25 + 0.6 * sweepWidth), sweepLight: snapKnob('sweepLight', 0.35 + 0.35 * sweepLight) }),
    } }
}

export const seededPulsar = (seed) => seededPulsarLook(seed).knobs

export const samePulsar = (a, b) =>
    a.style === b.style && a.beams === b.beams && NUMBER_KNOBS.every((key) => a[key] === b[key])

export const flares = (spec) => spec.beams === 'hourglass'
export const hasFlow = (spec) => flares(spec) || spec.style === 'streamers' || spec.sweeps > 0
