import { createRng, deriveSeed } from '../../rng'
import { ERUPTION } from '../star/eruptions'
import { fraction } from '../star/motion'
import { ease } from '../star/prominences/growth'

export type Direction = readonly [number, number, number]
export interface Quake { readonly at: Direction, readonly age: number, readonly power: number }

// Five clicked at once, plus one fading out
export const CLICKED = 6
const STREAMS = 4
export const MOST_EVENTS = CLICKED + STREAMS
// Seconds
const RISE = 1.1
const GAP = 16

/* Slow to rise, so nothing strobes */
export const powerAt = (age: number, seconds = ERUPTION): number => ease(0, RISE, age * seconds) * ease(0, 0.75, 1 - age)

export const randomPlace = (next: () => number): Direction => {
    const [y, turn] = [next() * 1.7 - 0.85, next() * 2 * Math.PI]
    const flat = Math.sqrt(1 - y * y)
    return [Math.cos(turn) * flat, y, Math.sin(turn) * flat]
}
/* Each stream strikes a whole number of times per loop, so the loop closes */
export const seededQuakes = (seed: number, amount: number, loopSeconds: number, phase: number): Quake[] => {
    const streams = amount > 0 ? 1 + Math.round(amount * (STREAMS - 1)) : 0
    const strikes = Math.max(1, Math.round(loopSeconds / GAP))
    const seconds = loopSeconds / strikes
    const long = Math.min(ERUPTION, seconds)
    return Array.from({ length: streams }, (_, i): Quake | null => {
        const at = (fraction(phase) * strikes + createRng(deriveSeed(seed, 160 + i)).next() * strikes) % strikes
        const age = fraction(at) * seconds / long
        if (age >= 1) return null
        const { next } = createRng(deriveSeed(seed, 1000 + i * 256 + Math.floor(at)))
        // In a short loop the front stops early, so it never races
        return { at: randomPlace(next), age: age * long / ERUPTION, power: powerAt(age, long) * (0.5 + 0.5 * next()) * (0.4 + 0.6 * amount) }
    }).filter((quake) => quake !== null)
}
