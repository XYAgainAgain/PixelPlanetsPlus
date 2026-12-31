import { createRng, deriveSeed } from '../rng.js'
import { fraction } from '../star/numbers.js'
import { ease } from '../star/prominences/curve.js'

// Seconds; mirrors ERUPTION in src/tsl/star/eruptions.ts
const LONGEST = 7
// Five clicked at once, plus one fading out
export const CLICKED = 6
const STREAMS = 4
export const MOST_EVENTS = CLICKED + STREAMS
// Seconds
const RISE = 1.1
const GAP = 16

/* Slow to rise, so nothing strobes */
export const powerAt = (age, seconds = LONGEST) => ease(0, RISE, age * seconds) * ease(0, 0.75, 1 - age)

const randomPlace = (next) => {
    const [y, turn] = [next() * 1.7 - 0.85, next() * 2 * Math.PI]
    const flat = Math.sqrt(1 - y * y)
    return [Math.cos(turn) * flat, y, Math.sin(turn) * flat]
}
export const seededQuakes = (seed, amount, loopSeconds, phase) => {
    const streams = amount > 0 ? 1 + Math.round(amount * (STREAMS - 1)) : 0
    const strikes = Math.max(1, Math.round(loopSeconds / GAP))
    const seconds = loopSeconds / strikes
    const long = Math.min(LONGEST, seconds)
    return Array.from({ length: streams }, (_, i) => {
        const at = (fraction(phase) * strikes + createRng(deriveSeed(seed, 160 + i)).next() * strikes) % strikes
        const age = fraction(at) * seconds / long
        if (age >= 1) return null
        const { next } = createRng(deriveSeed(seed, 1000 + i * 256 + Math.floor(at)))
        // In a short loop the front stops early, so it never races
        return { at: randomPlace(next), age: age * long / LONGEST, power: powerAt(age, long) * (0.5 + 0.5 * next()) * (0.4 + 0.6 * amount) }
    }).filter((quake) => quake !== null)
}

export const writeQuakes = ({ events, powers }, quakes) => {
    const shown = quakes.slice(0, MOST_EVENTS)
    shown.forEach(({ at, age, power }, i) => {
        events.array[i].set(...at, age)
        powers.array[i].set(power, 0, 0, 0)
    })
    return shown.length
}
