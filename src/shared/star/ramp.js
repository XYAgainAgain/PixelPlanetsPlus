import { clamp, exp, min, mix, select, vec3 } from 'three/tsl'

// Color steps a star cools by at its very edge, past the limb it has
const COOLER = 0.9

export const rampStep = (heat, facing, count = 7) => {
    const step = heat.oneMinus().mul(count).sub(0.5).toVar()
    const edge = facing.oneMinus().toVar()
    // Hot ground eases toward the first color, so it keeps some texture. exp() overflows on cold ground.
    return select(step.lessThan(1.0), exp(min(step.sub(1.0), 0.0)), step).add(edge.mul(edge).mul(edge).mul(COOLER))
}

export const starRamp = (heat, facing, colors) => {
    const at = rampStep(heat, facing, colors.length).toVar()
    return colors.slice(1).reduce((color, next, i) => mix(color, next, clamp(at.sub(i), 0.0, 1.0)), vec3(colors[0]))
}
