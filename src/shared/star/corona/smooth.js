import { clamp, float, max, mix, smoothstep, vec3 } from 'three/tsl'
import { HOT, SPILL } from './tones.js'

// Steps, so a corona that hardly dithers keeps a soft edge
const LEAST_FADE = 0.4

/* `at` counts whole steps from the middle of the first color, and both ends hold */
const rampAt = (colors, at) => colors.slice(1).reduce((color, next, i) => mix(color, next, clamp(at.sub(i), 0.0, 1.0)), vec3(colors[0]))

const paint = ({ heat, steps, hatch, cover }, colors) => {
    if (steps === SPILL) {
        // Wide, or one flat tone reads as a patch stuck over the edge. Its middle is where half of PPP's dither shows.
        const lit = smoothstep(-1.1, 1.55, heat).toVar()
        return { color: mix(colors[HOT[2]], colors[HOT[1]], lit), alpha: lit }
    }
    const warm = heat.toVar()
    const color = rampAt(steps.map((i) => colors[i]), float(1.0).sub(warm).mul(steps.length).add(hatch / 2 - 0.5).toVar())
    return { color, alpha: cover ?? smoothstep(0.0, Math.max(hatch, LEAST_FADE) / steps.length, warm) }
}

export const smoothTone = (tone, colors) => {
    const under = paint(tone, colors)
    if (!tone.over) return under
    const over = paint(tone.over, colors)
    const [low, cover] = [under.alpha.toVar(), over.alpha.toVar()]
    const alpha = mix(low, 1.0, cover).toVar()
    return { color: mix(under.color.mul(low), over.color, cover).div(max(alpha, 0.0001)), alpha }
}
