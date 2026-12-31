import { abs, clamp, mix, smoothstep } from 'three/tsl'

// Places in a star's list of 12 colors
const [WHITE, BRIGHT, WARM, SHADE, DARK, VEIN, EMBER, COAL] = [0, 1, 2, 3, 4, 5, 10, 11]
// Shares of what is behind it that a flame hides off the disc and over it, because light on light would clip there
const [OFF, OVER] = [0.55, 0.95]

/* `floor(level) >= least` over a rising stack of colors, without the steps: each one is whole in the middle of its level */
const climb = (level, base, ...stops) => {
    let color = base
    let below = stops[0][0] - 1
    for (const [least, next] of stops) {
        color = mix(color, next, clamp(level.sub(below + 0.5).div(least - below), 0.0, 1.0))
        below = least
    }
    return color
}
const blaze = (level, colors, soft) => climb(level, mix(colors[COAL], colors[EMBER], soft), [2, colors[EMBER]], [3, colors[WARM]], [4, colors[BRIGHT]], [5, colors[WHITE]])

export const smoothCard = ({ heat, leg }, past, colors, soft) => {
    const level = heat.mul(3.3).toVar()
    const place = level.add(0.55).toVar()
    const foot = climb(place, colors[SHADE], [3, colors[BRIGHT]], [5, colors[WHITE]])
    return { color: mix(foot, blaze(place, colors, soft), smoothstep(0.18, 0.34, leg)), alpha: smoothstep(0.1, 0.9, level), hides: mix(OVER, OFF, past) }
}

export const smoothRope = (heat, across, past, colors, soft) => {
    const level = heat.mul(3.3).toVar()
    return { color: blaze(level.add(0.5).toVar(), colors, soft), alpha: smoothstep(0.1, 0.9, level).mul(smoothstep(0.6, 1.0, abs(across)).oneMinus()), hides: mix(OVER, OFF, past) }
}

export const smoothRibbon = ({ over, solid, strength, broad, fine }, across, past, colors) => ({
    color: climb(strength.mul(2.0).add(3.2).add(fine.mul(1.8)).add(broad.mul(1.6)).toVar(), colors[WARM], [3, colors[SHADE]], [4, colors[DARK]], [5, colors[VEIN]]),
    // The edge only fades, or a barb shows its outline where it crosses the ribbon
    alpha: smoothstep(-0.2, 0.45, solid).mul(smoothstep(0.7, 1.0, abs(across)).oneMinus()).mul(over).mul(past.oneMinus()),
    hides: 1.0,
})

export const smoothBurst = (heat, colors, soft) => {
    const level = heat.mul(4.6).toVar()
    return { color: climb(level.add(0.4).toVar(), mix(colors[COAL], colors[EMBER], soft), [2, colors[EMBER]], [4, colors[BRIGHT]], [5, colors[WHITE]]), alpha: smoothstep(0.1, 1.1, level), hides: OFF }
}
