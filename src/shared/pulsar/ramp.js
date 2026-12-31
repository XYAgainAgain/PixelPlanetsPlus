import { clamp, mix, smoothstep, vec3 } from 'three/tsl'

export const pulsarRamp = (value, colors) => {
    const at = value.sub(1.5).toVar()
    return {
        color: colors.slice(1).reduce((color, next, i) => mix(color, next, clamp(at.sub(i), 0.0, 1.0)), vec3(colors[0])),
        alpha: smoothstep(0.4, 1.5, value),
    }
}
