import { beatOf, fraction, loopOf, SWELL, turnOf } from '../numbers.js'

const TAU = 2 * Math.PI

/* Mirrors writeStar() in ../surface.js and meshAngles() in ../clock.js */
export const clockOf = ({ settings, pose }, phase, turning = phase) => {
    const knobs = { pulse: settings.pulse, rotation: settings.spin * 60, churn: settings.churn * 60 }
    const beat = beatOf({ knobs }, phase)
    return { beat, swell: 1 + SWELL * beat, time: fraction(fraction(phase) * loopOf(knobs).churns), turn: turnOf({ pivot: pose.pivot * 360 / TAU, knobs }, turning) }
}

export const writeColors = (colors, hexes) => {
    if (colors.from === hexes) return
    colors.from = hexes
    colors.forEach((color, i) => {
        const hex = parseInt(hexes[i].slice(1), 16)
        color.value.set((hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255)
    })
}
