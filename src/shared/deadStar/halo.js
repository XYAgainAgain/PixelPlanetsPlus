import { fract, max, pow, sin, step } from 'three/tsl'
import { drift, salted, swing } from '../star/parts.js'
import { beat } from './parts.js'

export const halo = ({ t, rim }, seed, strength, _samples, time, _rows, soft = false) => {
    const air = swing(rim.mul(2.3).add(drift(time, 1, 0.3)), salted(seed, 241)).toVar()
    const breath = sin(beat(time, 1).add(air.mul(3.0))).toVar()
    // Only ever stretches, so the edge stays inside the reach
    const out = max(t, 0.0).toVar()
    const far = out.mul(air.mul(0.045).add(breath.mul(0.03)).add(0.15).mul(out).add(1.02)).toVar()
    const fade = max(far.oneMinus(), 0.0).toVar()
    // 0.2 is one step of the host's five, so no point of the breath hides a ring
    const lap = far.mul(4).sub(beat(time, 1).div(2 * Math.PI))
    const rings = soft ? sin(lap.mul(-2 * Math.PI)).mul(0.1) : step(0.5, fract(lap)).mul(0.2).sub(0.1)
    return pow(fade, 0.75).mul(strength.mul(0.45).add(0.52)).add(rings.mul(fade.mul(8.0).min(1.0))).sub(0.01)
}
