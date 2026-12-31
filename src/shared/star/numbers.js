const TAU = 2 * Math.PI

export const fraction = (value) => value - Math.floor(value)

// Share the star swells at Pulse 100%
export const SWELL = 0.07
// Heat gained at Pulse 100%
const FLUSH = 0.12

const STILL_LOOP = 24
const PULSE_BEAT = 9
export const loopOf = ({ rotation, churn, loop }) => {
    const turning = Math.abs(rotation) > 0.001
    const seconds = loop ?? (turning ? 60 / Math.abs(rotation) : churn > 0 ? 60 / churn : STILL_LOOP)
    return {
        seconds, turns: turning ? Math.sign(rotation) * Math.max(1, Math.round(Math.abs(rotation) * seconds / 60)) : 0,
        churns: churn > 0 ? Math.max(1, Math.round(churn * seconds / 60)) : 0,
        pulses: Math.max(1, Math.round(seconds / PULSE_BEAT)),
    }
}
export const turnOf = (star, phase) => fraction(star.pivot / 360 + loopOf(star.knobs).turns * phase) * TAU
const pulseAt = (pulse, { pulses }, phase) => pulse * Math.sin(fraction(phase * pulses) * TAU)
export const beatOf = ({ knobs }, phase) => pulseAt(knobs.pulse, loopOf(knobs), phase)

const MOST_OCTAVES = 7
// Assumed frequency step between octaves
const OCTAVE_STEP = 2.17
export const octavesFor = (cells, scale, detail, pixels) => {
    const finest = 1 + Math.floor(Math.log(pixels / 2 / (cells / scale) / 1.6) / Math.log(OCTAVE_STEP))
    return Math.max(1, Math.min(MOST_OCTAVES, finest, 4 + detail + (cells < 2 ? 1 : 0)))
}

const PLAIN = { cells: 1, heat: 0 }
const FEW = {
    mommyship: { cells: 1.15, heat: 0.08 },
    curls: { cells: 1.45, heat: 0 },
    pebbles: { cells: 1, heat: -0.02 },
    jetStreams: { cells: 1.2, heat: 0.03 },
    taffy: { cells: 1.7, heat: 0.02 },
}
// Cells per star radius where the tuning starts, and where it is full
const FEW_FROM = 3
const FEW_FULL = 1.8
export const tuningFor = (first, second, mix, cells) => {
    const few = Math.min(1, Math.max(0, (FEW_FROM - cells) / (FEW_FROM - FEW_FULL)))
    const [a, b] = [FEW[first] ?? PLAIN, second ? FEW[second] ?? PLAIN : PLAIN]
    const share = second ? mix : 0
    const blended = (key) => PLAIN[key] + (a[key] + (b[key] - a[key]) * share - PLAIN[key]) * few
    return { cells: blended('cells'), heat: blended('heat') }
}

export const stillNumbers = ({ cells, knobs }, { first, second, mix }) => {
    const tuning = tuningFor(first, second, mix, cells)
    return { knobs, loop: loopOf(knobs), count: cells * tuning.cells, warmth: knobs.warmth + tuning.heat }
}
export const movingNumbers = ({ knobs, loop, count, warmth }, pixels, phase) => {
    const beat = pulseAt(knobs.pulse, loop, phase)
    return {
        beat,
        swell: 1 + SWELL * beat,
        cells: count / knobs.scale,
        octaves: octavesFor(count, knobs.scale, knobs.detail, pixels),
        warmth: warmth + FLUSH * beat,
    }
}
export const starNumbers = (star, looks, pixels, phase) => movingNumbers(stillNumbers(star, looks), pixels, phase)

export const samplesAcross = ({ x, y, z }, fov, height) => {
    const flat = Math.sqrt(Math.max(x * x + y * y + z * z - 1, 1e-6))
    return Math.min(8192, Math.max(16, height / (Math.tan(fov * Math.PI / 360) * flat)))
}
