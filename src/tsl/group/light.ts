import { faceRamp, slot } from '../deadStar/palettes'
import type { DeadStar } from '../deadStar/spec'
import type { StarTypeId } from '../settings'
import type { AnyStar } from '../star/choice'
import type { Star } from '../star/spec'
import { RAMP } from '../star/uniforms'
import type { MeasuredStar } from './measure'
import type { Layout } from './orbits'

export const kelvinOf = ({ star }: MeasuredStar): number => (star as Star | DeadStar).kelvin
/* 0–1: how brightly star j lights star i */
const powerOf = (stars: readonly MeasuredStar[], { places }: Layout, i: number, j: number): number => {
    const [a, b] = [places[i]!, places[j]!]
    const away = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    const light = (stars[j]!.width / 2 / away) ** 2 * Math.min(200, (kelvinOf(stars[j]!) / kelvinOf(stars[i]!)) ** 4)
    return light / (light + 0.12)
}
/* The star that lights star i the most, and how much */
export const lightOn = (stars: readonly MeasuredStar[], layout: Layout, i: number): { readonly from: number, readonly power: number } => {
    const [first, second] = stars.map((_, from) => from).filter((from) => from !== i).map((from) => ({ from, power: powerOf(stars, layout, i, from) })).sort((a, b) => b.power - a.power)
    // Two equal lights cancel, so the brightest one can change without a jump
    return { from: first!.from, power: first!.power * (1 - Math.min(1, (second?.power ?? 0) / Math.max(first!.power, 1e-6)) ** 2) }
}
/* The colors that a surface steps through, in the order of its shader */
export const rampOf = (type: StarTypeId) => (colors: AnyStar['colors']): readonly string[] =>
    type === 'star' ? colors.slice(0, RAMP) : [...colors.slice(0, 6), ...faceRamp(colors), colors[slot('Scar')]!, colors[slot('Crack')]!]
