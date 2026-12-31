/* Free of three.js. Lengths are star radii. */
import { cellsIn, closing, fraction, noise3 } from './wave.js'

// From the pulsar in the Known Galaxy: cells per star radius, cells a second outward and in place, and share
const WAVES = [[0.039, 0.8, 1.5, 1], [0.0897, 1.4, 2.5, 0.5]]
const STRENGTH = 1.92
// How far the funnel's middle strays, next to its width
const LEAN = 0.6
export const KNOTS = 12
export const WOBBLE = { strength: 1, speed: 1 }

// Noise cells per star radius: how fast the two sides drift apart on the way to their rims
const APART = 0.02
// Noise cells a second along the rim
const RIPPLE = 1.7
// Seconds, for a clock that never has to close
const LONG = 1000

const TAU = 2 * Math.PI

const waves = (along, sign, seconds, loop, lane) => WAVES.reduce((sum, [size, out, change, share], i) => {
    const [outward, changing] = [closing(out, loop), closing(change, loop)]
    return sum + share * noise3(
        along * size - seconds * outward, seconds * changing, lane * 17.3 + i * 5.1 + sign * along * APART,
        Math.round(outward * (loop ?? 0)), Math.round(changing * (loop ?? 0)),
    )
}, 0)

// The flicker at the poles and the field's pulse in the galaxy, around a mean of 1
const lightAt = (seconds, loop) => {
    const wave = (rate, start = 0) => Math.sin(closing(rate / TAU, loop) * TAU * seconds + start)
    return { pole: 1 + 0.23 * wave(12), pulse: (0.35 + 0.2 * wave(6) + 0.12 * wave(10, 1.5) + 0.3 * Math.max(0, wave(4.5)) ** 3) / 0.41 }
}

export const wobbleAt = (seconds, length, seed, { strength = 1, speed = 1 } = WOBBLE, { calm = false, loop } = {}) => {
    const pace = speed * (calm ? 0.1 : 1)
    const force = strength * STRENGTH * (calm ? 0.6 : 1)
    // The sway of the middle runs a little slower than the width
    const noise = (along, sign, slower, lane) => waves(along, sign, seconds * pace * slower, loop && loop * pace * slower, lane)
    const side = (sign) => Array.from({ length: KNOTS }, (_, i) => {
        const along = length * i / (KNOTS - 1)
        const stray = LEAN * force * along / (along + 3)
        return [force * noise(along, sign, 1, seed), stray * noise(along, sign, 0.8, seed + 1), stray * noise(along, sign, 0.8, seed + 2)]
    })
    const span = loop ?? LONG
    const period = cellsIn(RIPPLE * pace, span)
    const still = pace === 0
    return {
        upper: side(1), lower: side(-1), force, period, ripple: still ? 0 : fraction(seconds / span) * period,
        ...(calm ? { pole: 1, pulse: 1 } : lightAt(seconds, loop)),
    }
}
