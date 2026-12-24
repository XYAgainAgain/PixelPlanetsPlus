import { fract, max, pow, sin, step } from 'three/tsl'
import { beat, drift, salted, swing } from './parts'
import type { Glow } from './contract'

export const halo: Glow = (u, k) => ({ t, rim }) => {
    const air = swing(rim.mul(2.3).add(drift(u, 1, 0.3)), salted(u, 241)).toVar()
    const breath = sin(beat(u, 1).add(air.mul(3.0))).toVar()
    // Only ever stretches, so the edge stays inside the reach
    const out = max(t, 0.0).toVar()
    const far = out.mul(air.mul(0.045).add(breath.mul(0.03)).add(0.15).mul(out).add(1.02)).toVar()
    const fade = max(far.oneMinus(), 0.0).toVar()
    // 0.2 is one palette step, so no point of the breath hides a ring
    const rings = step(0.5, fract(far.mul(4).sub(beat(u, 1).div(2 * Math.PI)))).mul(0.2).sub(0.1)
    return pow(fade, 0.75).mul(k.strength.mul(0.45).add(0.52)).add(rings.mul(fade.mul(8.0).min(1.0))).sub(0.01)
}
