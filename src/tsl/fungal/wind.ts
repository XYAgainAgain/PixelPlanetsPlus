import type { Spot } from './fields'

// Laps around the planet per loop. Whole, so what rides the wind closes its loop.
export const WIND_LAPS = 2
/* The wind circles this axis, blowing from +z toward +x */
export const WIND_AXIS: Spot = [0.2 / Math.hypot(0.2, 0.96, 0.2), 0.96 / Math.hypot(0.2, 0.96, 0.2), -0.2 / Math.hypot(0.2, 0.96, 0.2)]

export const cross = (a: Spot, b: Spot): Spot => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: Spot, b: Spot): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const plus = (a: Spot, b: Spot, by = 1): Spot => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by]
export const scaled = (a: Spot, by: number): Spot => [a[0] * by, a[1] * by, a[2] * by]
export const long = (a: Spot): number => Math.sqrt(dot(a, a))
export const unit = (a: Spot): Spot => scaled(a, 1 / long(a))
export const fract = (value: number): number => value - Math.floor(value)
export const ease = (from: number, to: number, value: number): number => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

export const FROM = unit(plus([0, 0, 1], WIND_AXIS, -WIND_AXIS[2]))
export const EAST = cross(WIND_AXIS, FROM)
/* Radians downwind of FROM */
export const lonOf = (at: Spot): number => Math.atan2(dot(at, EAST), dot(at, FROM))

export const blow = (at: Spot, angle: number): Spot => {
    const [c, s, side, lift] = [Math.cos(angle), Math.sin(angle), cross(WIND_AXIS, at), dot(WIND_AXIS, at) * (1 - Math.cos(angle))]
    return [at[0] * c + side[0] * s + WIND_AXIS[0] * lift, at[1] * c + side[1] * s + WIND_AXIS[1] * lift, at[2] * c + side[2] * s + WIND_AXIS[2] * lift]
}
