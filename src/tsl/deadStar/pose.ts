import { ballOf } from '../star/frame'
import { DEGREE, turnOf } from '../star/pose'
import { RIM_CUT } from '../star/shape'
import type { Direction } from './quakes'
import type { DeadStar } from './spec'

// Spin axis to magnetic axis
const LEAN = 28 * DEGREE
export const POLE: Direction = [Math.sin(LEAN), Math.cos(LEAN), 0]

/* Radians */
export interface Angles { readonly tilt: number, readonly tip: number, readonly turn: number }
export const anglesOf = (star: DeadStar, phase: number): Angles => ({
    tilt: -star.tilt * DEGREE, tip: star.tip * DEGREE, turn: turnOf(star, phase),
})

/* Mirrors toStar in ../star/shape.ts */
export const levelToStar = ({ tip, turn }: Angles, [x, y, z]: Direction): Direction => {
    const back = y * Math.sin(tip) + z * Math.cos(tip)
    return [x * Math.cos(turn) - back * Math.sin(turn), y * Math.cos(tip) - z * Math.sin(tip), x * Math.sin(turn) + back * Math.cos(turn)]
}
/* x right, y up, z toward the viewer */
export const starToView = ({ tilt, tip, turn }: Angles, [x, y, z]: Direction): Direction => {
    const across = x * Math.cos(turn) + z * Math.sin(turn)
    const back = z * Math.cos(turn) - x * Math.sin(turn)
    const down = y * Math.cos(tip) + back * Math.sin(tip)
    return [across * Math.cos(tilt) + down * Math.sin(tilt), across * Math.sin(tilt) - down * Math.cos(tilt), back * Math.cos(tip) - y * Math.sin(tip)]
}

/* Near the middle of the disc: a patch at its edge can miss every pixel */
export const placeInView = (star: DeadStar, phase: number, next: () => number): Direction => {
    const [out, turn] = [Math.sqrt(next()) * 0.7, next() * 2 * Math.PI]
    return levelToStar(anglesOf(star, phase), [Math.cos(turn) * out, Math.sin(turn) * out, Math.sqrt(1 - out * out)])
}

/* `x` and `y` in disc radii from the center, y down; null off the disc */
export const pointOnDead = (x: number, y: number, star: DeadStar, pixels: number, phase: number): Direction | null => {
    const ball = ballOf(star.knobs.size, pixels)
    const angles = anglesOf(star, phase)
    const [across, down] = [x, y].map((value) => Math.floor(value * ball / 2) * 2 / ball) as [number, number]
    const inside = 1 - across * across - down * down
    if (inside <= RIM_CUT ** 2) return null
    const [c, s] = [Math.cos(angles.tilt), Math.sin(angles.tilt)]
    const bend = 1 / (1 - star.knobs.bend)
    const facing = Math.sqrt(inside)
    const near = 1 - (1 - facing) * bend
    const wide = Math.sqrt(Math.max(0, bend * (1 + near) / (1 + facing)))
    return levelToStar(angles, [(across * c - down * s) * wide, (across * s + down * c) * wide, near])
}
