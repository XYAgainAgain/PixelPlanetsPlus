/* Free of three.js, so the link codec can share it. Lengths in the pulsar files are body widths unless marked. */
import { createRng, deriveSeed } from '../../rng'

export const STYLES = {
    plasma: { label: 'Plasma', about: 'Currents crackling through the closed field, bursting out of the polar caps' },
    lines: { label: 'Field Lines', about: 'Dipole loops from pole to pole, lit by pulses that run along them' },
    coil: { label: 'Poloidal Loops', about: 'Loops wound around the field\'s ring, lit by pulses that run along them' },
    attractor: { label: 'Strange Attractor', about: 'Chaotic trails around the star, with a jet through it' },
} as const
export type StyleId = keyof typeof STYLES
export const STYLE_IDS = Object.keys(STYLES) as StyleId[]

export const SLOTS = [
    'White core', 'Star', 'Star shade', 'Halo', 'Beam', 'Beam middle', 'Beam deep', 'Field', 'Field middle', 'Field deep', 'Spark',
] as const
export type Colors = readonly string[]

/* Shares run 0–1 */
export interface PulsarKnobs {
    readonly style: StyleId
    // Hz
    readonly spin: number
    // Degrees, spin axis to magnetic axis
    readonly lean: number
    readonly field: number
    // Outer radius
    readonly size: number
    readonly thickness: number
    readonly twist: number
    readonly arcs: number
    // Degrees across the cone
    readonly beamWidth: number
    readonly beamLength: number
    readonly grain: number
    // Radius
    readonly star: number
    readonly pulse: number
}

export type NumberKnob = Exclude<keyof PulsarKnobs, 'style'>

/* The pose store's values, in degrees: roll is the Tilt, tip leans the spin axis toward the viewer, and pivot turns the star. */
export interface PulsarPose {
    readonly tip: number
    readonly roll: number
    readonly pivot: number
}
export type PulsarSpec = PulsarKnobs & PulsarPose
export const UPRIGHT: PulsarPose = { tip: 0, roll: 0, pivot: 0 }

// Min, max, and slider step
export const RANGES = {
    spin: [0.1, 1500, 0.01],
    lean: [0, 90, 1],
    field: [0, 1, 0.01],
    size: [0.25, 0.75, 0.01],
    thickness: [0, 1, 0.01],
    twist: [0, 1, 0.01],
    arcs: [0, 1, 0.01],
    beamWidth: [4, 40, 1],
    beamLength: [0, 1, 0.01],
    grain: [0, 1, 0.01],
    star: [0.06, 0.24, 0.005],
    pulse: [0, 1, 0.01],
} as const satisfies Record<NumberKnob, readonly [number, number, number]>
export const NUMBER_KNOBS = Object.keys(RANGES) as NumberKnob[]

/* Link steps per unit */
export const UNITS: Readonly<Record<NumberKnob, number>> = {
    spin: 100, lean: 1, field: 100, size: 100, thickness: 100, twist: 100, arcs: 100,
    beamWidth: 1, beamLength: 100, grain: 100, star: 1000, pulse: 100,
}

/* To link precision, inside the range; + 0 drops a negative zero */
export const snapKnob = (key: NumberKnob, value: number): number => {
    const [low, high] = RANGES[key]
    return Math.min(high, Math.max(low, Math.round(value * UNITS[key]) / UNITS[key])) + 0
}

// Eye to star; near, so a beam toward the viewer opens up
export const EYE = 2.8
const LONGEST_BEAM = 1.4
const FIELD_REACH = 0.98

export const beamLengthOf = (spec: PulsarKnobs): number => spec.star + spec.beamLength * (LONGEST_BEAM - spec.star)
const reachOf = (length: number): number => Math.max(FIELD_REACH, length / Math.sqrt(1 - (length / EYE) ** 2) + 0.02)
export const pulsarReach = (spec: PulsarKnobs): number => reachOf(beamLengthOf(spec))

// Logarithmic: equal travel is an equal ratio of speeds
const [SLOWEST, FASTEST] = RANGES.spin
const SPIN_STEPS = 1000
export const hertzAt = (position: number): number => {
    const hertz = SLOWEST * (FASTEST / SLOWEST) ** (position / SPIN_STEPS)
    const digits = 10 ** (Math.floor(Math.log10(hertz)) - 1)
    return snapKnob('spin', Math.round(hertz / digits) * digits)
}
export const spinPosition = (hertz: number): number => Math.round(SPIN_STEPS * Math.log(hertz / SLOWEST) / Math.log(FASTEST / SLOWEST))
/* The next rate above (`way` 1) or below (−1); neighboring positions often round alike */
export const stepHertz = (hertz: number, way: 1 | -1): number => {
    for (let position = spinPosition(hertz) + way; position >= 0 && position <= SPIN_STEPS; position += way) {
        const next = hertzAt(position)
        if (way > 0 ? next > hertz : next < hertz) return next
    }
    return hertz
}
/* Padded to the two significant digits the slider writes */
export const showHertz = (hertz: number): string => {
    const stored = Math.round(hertz * UNITS.spin) / UNITS.spin
    const shown = stored.toLocaleString('en-US', { minimumFractionDigits: stored < 1 ? 2 : stored < 10 ? 1 : 0, maximumFractionDigits: 2 })
    return `${shown} Hz, ${Math.round(stored * 60).toLocaleString('en-US')} RPM`
}

/* The field's outer edge is `size`, and a thick tube closes the ring's hole. */
export const tubeOf = ({ size, thickness }: PulsarKnobs): { ring: number, tube: number } => {
    const share = 0.12 + 0.87 * thickness
    const ring = size / (1 + share)
    return { ring, tube: ring * share }
}

const channel = (value: number): string => {
    const clamped = Math.min(1, Math.max(0, value))
    const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
    return Math.round(encoded * 255).toString(16).padStart(2, '0')
}
const oklch = (light: number, chroma: number, hue: number): string => {
    const a = chroma * Math.cos(hue * Math.PI / 180)
    const b = chroma * Math.sin(hue * Math.PI / 180)
    const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3
    return `#${channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}${channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)}${channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)}`
}

const toward = (hue: number, target: number, share: number): number => hue + (((target - hue) % 360 + 540) % 360 - 180) * share
/* Deep steps lean toward blue and violet, as pixel-art shadows do */
export const schemeOf = (star: number, beam: number, field: number, vivid = 1): Colors => [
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
} as const satisfies Record<string, { label: string, colors: Colors }>
export type ColorSetId = keyof typeof COLOR_SETS

/* Any 0–1 source works, so a seed and Random Palette pick the same way */
export const randomScheme = (next: () => number): Colors => {
    const star = next() * 360
    const beam = star + (next() - 0.5) * 70
    const apart = 60 + next() * 120
    return schemeOf(star, beam, beam + (next() < 0.5 ? apart : -apart), 0.85 + next() * 0.25)
}

export const seededColors = (seed: number): Colors => randomScheme(createRng(deriveSeed(seed, 41)).next)

export const DEFAULT_PULSAR: PulsarKnobs = {
    style: 'plasma', spin: 1, lean: 24, field: 0.7, size: 0.6, thickness: 0.97, twist: 0, arcs: 0.6,
    beamWidth: 12, beamLength: 0.6, grain: 0.5, star: 0.11, pulse: 0.7,
}

// Its tip and roll are pose values, which lookOf hands back beside the knobs.
const BASE: PulsarKnobs & Pick<PulsarPose, 'tip' | 'roll'> = {
    style: 'plasma', spin: 1, lean: 40, tip: 18, roll: 0, field: 0.6, size: 0.5, thickness: 0.8, twist: 0, arcs: 0.4,
    beamWidth: 14, beamLength: 0.9, grain: 0.5, star: 0.12, pulse: 0.6,
}

type LookKnobs = Partial<PulsarKnobs & Pick<PulsarPose, 'tip' | 'roll'>>
interface Look { seed: number, colors: Colors, knobs: LookKnobs }
const look = (seed: number, colors: Colors, knobs: LookKnobs): Look => ({ seed, colors, knobs })

export const LOOKS = {
    'Average Pulsar': look(12, COLOR_SETS.stormglass.colors, { style: 'plasma', spin: 1, lean: 24, tip: 22, field: 0.7, size: 0.6, thickness: 0.97, arcs: 0.6, beamWidth: 12, beamLength: 0.60, star: 0.11, pulse: 0.7 }),
    'Lighthouse': look(4, COLOR_SETS.ember.colors, { style: 'lines', spin: 0.5, lean: 68, tip: 10, roll: 8, field: 0.4, size: 0.36, thickness: 0.5, arcs: 0.1, beamWidth: 17, beamLength: 1, grain: 0.55, star: 0.095, pulse: 0.6 }),
    'Down the Barrel': look(21, COLOR_SETS.aurora.colors, { style: 'plasma', spin: 1, lean: 38, tip: 48, field: 0.55, size: 0.62, thickness: 0.7, arcs: 0.5, beamWidth: 22, beamLength: 0.60, grain: 0.6, star: 0.12, pulse: 0.8 }),
    'Magnetar': look(66, COLOR_SETS.magnetar.colors, { style: 'lines', spin: 0.2, lean: 30, tip: 24, roll: 340, field: 1, size: 0.72, thickness: 0.75, twist: 0.8, arcs: 1, beamWidth: 8, beamLength: 0.51, grain: 1, star: 0.1, pulse: 1 }),
    'Night Light': look(8, COLOR_SETS.candy.colors, { style: 'coil', spin: 0.1, lean: 14, tip: 30, roll: 350, field: 0.35, size: 0.5, thickness: 0.35, arcs: 0, beamWidth: 20, beamLength: 0.43, grain: 0.2, star: 0.17, pulse: 0.25 }),
    'Tesla Coil': look(15, COLOR_SETS.lighthouse.colors, { style: 'coil', spin: 1, lean: 34, tip: 38, field: 0.8, size: 0.66, thickness: 0.42, twist: 0.45, arcs: 0.9, beamWidth: 9, beamLength: 0.57, star: 0.12, pulse: 0.7 }),
    'Strange Attractor': look(3, COLOR_SETS.absinthe.colors, { style: 'attractor', spin: 0.6, lean: 28, tip: 16, field: 0.75, size: 0.6, thickness: 0.6, arcs: 0.2, beamWidth: 7, beamLength: 0.64, star: 0.09, pulse: 0.6 }),
    'Grey Ghost': look(30, COLOR_SETS.ghost.colors, { style: 'lines', spin: 0.4, lean: 48, tip: 12, roll: 30, field: 0.5, size: 0.6, thickness: 0.9, arcs: 0.1, beamWidth: 28, beamLength: 0.54, grain: 0.8, star: 0.1, pulse: 0.5 }),
    'Sideways Siren': look(91, schemeOf(35, 20, 225, 1.1), { style: 'plasma', spin: 2, lean: 80, tip: 4, field: 0.6, size: 0.45, thickness: 0.55, arcs: 0.35, beamWidth: 18, beamLength: 0.62, grain: 0.5, star: 0.15, pulse: 0.9 }),
    'Millisecond Pulsar': look(77, COLOR_SETS.aurora.colors, { style: 'plasma', spin: 716, lean: 50, tip: 25, field: 0.5, size: 0.55, thickness: 0.8, arcs: 0.6, beamWidth: 10, beamLength: 1, grain: 0.6, star: 0.1, pulse: 0.8 }),
} as const satisfies Record<string, Look>
export type LookName = keyof typeof LOOKS
export const LOOK_NAMES = Object.keys(LOOKS) as LookName[]

export interface PulsarLook {
    readonly seed: number
    readonly colors: Colors
    readonly knobs: PulsarKnobs
    // Degrees, for the pose store: tip is Tip, roll is Tilt
    readonly tip: number
    readonly roll: number
}

const split = ({ tip, roll, ...knobs }: PulsarKnobs & Pick<PulsarPose, 'tip' | 'roll'>): Omit<PulsarLook, 'seed' | 'colors'> => ({ knobs, tip, roll })

/* Knobs a look leaves out come from BASE. */
export const lookOf = (name: LookName): PulsarLook => {
    const { seed, colors, knobs } = LOOKS[name]
    return { seed, colors, ...split({ ...BASE, ...knobs }) }
}

/* Starts at a named look and strays a little from each of its values, so every seed looks picked on purpose. */
export const seededPulsarLook = (seed: number): Omit<PulsarLook, 'seed' | 'colors'> => {
    const rng = createRng(deriveSeed(seed, 71)).next
    const spread = (amount: number): number => (rng() * 2 - 1) * amount
    // Its long-exposure cones hide the star, so it comes up less often.
    const weight = (name: LookName): number => name === 'Millisecond Pulsar' ? 0.4 : 1
    let pick = rng() * LOOK_NAMES.reduce((sum, name) => sum + weight(name), 0)
    const picked = lookOf(LOOK_NAMES.find((name) => (pick -= weight(name)) < 0) ?? LOOK_NAMES[0]!)
    const base = { ...picked.knobs, tip: picked.tip, roll: picked.roll }
    const within = (key: NumberKnob, value: number, low: number = RANGES[key][0], high: number = RANGES[key][1]): number =>
        snapKnob(key, Math.min(high, Math.max(low, value)))
    const degrees = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, Math.round(value))) + 0
    return split({
        style: base.style,
        spin: hertzAt(Math.min(SPIN_STEPS, Math.max(0, spinPosition(base.spin) + Math.round(spread(40))))),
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
}

export const seededPulsar = (seed: number): PulsarKnobs => seededPulsarLook(seed).knobs

export const samePulsar = (a: PulsarKnobs, b: PulsarKnobs): boolean =>
    a.style === b.style && NUMBER_KNOBS.every((key) => a[key] === b[key])
