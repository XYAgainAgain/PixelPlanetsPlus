import { abs, float, max, min } from 'three/tsl'

export const haloGlow = (away, star, pulse) => {
    const reach = float(0.7).add(pulse.mul(1.5))
    return float(1.0).sub(away.div(star).sub(1.0).div(reach))
}
export const haloValue = (glow, pulse) => glow.mul(pulse.mul(0.8).add(2.6)).add(0.2)

export const crossFlare = (spot, flare, pulse, thinnest) => {
    const glint = flare.mul(pulse.mul(0.6).add(0.4))
    const shine = float(1.0).sub(max(abs(spot.x), abs(spot.y)).div(glint.mul(0.75).max(0.001))).toVar()
    const arm = max(abs(spot.x), abs(spot.y))
    const width = min(shine.mul(shine).mul(0.022), arm.mul(0.3)).max(thinnest)
    return { shine, value: shine.mul(3.2), across: min(abs(spot.x), abs(spot.y)), width }
}
