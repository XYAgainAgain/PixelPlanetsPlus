import { SWELL } from '../../shared/star/numbers.js'
import { prominenceReach } from './prominences/growth'
import type { Star } from './spec'

export { SWELL }

const flares = new WeakMap<Star, number>()
const flareReach = (star: Star): number => {
    const { seed, knobs: { activity, flares: scale } } = star
    const top = flares.get(star) ?? prominenceReach({ seed, activity, scale })
    flares.set(star, top)
    return top
}

export interface Shown { readonly corona: boolean, readonly prominences: boolean }
const EVERYTHING: Shown = { corona: true, prominences: true }
/* Star radii from the center; `launch` is how high clicked eruptions reach */
export const starReach = (star: Star, { corona, prominences } = EVERYTHING, launch = 0): number => {
    const { outline, pulse, reach } = star.knobs
    const top = Math.max(corona ? reach : 0, prominences ? flareReach(star) : 0, launch)
    return (1 + outline) * (1 + pulse * SWELL) * (1 + top)
}
/* Disc width in art pixels; even, so it centers between two cells */
export const ballOf = (size: number, pixels: number): number => Math.max(6, 2 * Math.round(size * pixels / 2))
/* Art pixels across the picture; even, so the star centers between the two middle cells */
export const cellsFor = (reach: number, pixels: number): number => 2 * Math.ceil(pixels / 2 * reach + 2)
