import { mix, pow, smoothstep } from 'three/tsl'
import { ridge, salted, swing } from '../parts.js'
import { createStream } from './parts.js'
import { HOT, spill, tone } from './tones.js'

const style = (source, front) => {
    const { star: { seed }, knobs: c } = source
    const stream = createStream(source, 6, 1.4, 0.3, 0)
    const slowAt = source.orbit(1, 0.45)
    const fineAt = source.orbit(-1, 0.35)
    const breath = source.wave(1)
    return { paint: (place) => {
        const { t, h, rim, still } = place
        const slow = swing(rim.mul(h.mul(1.2).add(1.5)).add(slowAt), salted(seed, 60)).toVar()
        const fine = swing(stream(place).add(still.yzx.mul(slow.mul(1.6))).add(fineAt), salted(seed, 61)).toVar()
        const flicker = fine.mul(0.52).add(slow.mul(0.46)).add(breath.mul(0.02)).toVar()
        if (front) return spill(flicker.add(mix(0.6, 0.82, c.strength)).add(h.mul(mix(16.0, 5.0, smoothstep(-0.3, 0.5, slow)))))
        const top = flicker.add(mix(0.3, 0.88, c.strength)).max(0.0).toVar()
        const high = t.max(0.0).toVar()
        const lick = ridge(fine).sub(0.42).max(0.0).mul(smoothstep(-0.4, 0.15, slow).oneMinus()).mul(1.15)
        const swell = smoothstep(-0.15, 0.6, slow).mul(0.44)
        const far = mix(0.34, 0.48, c.pulse).add(breath.mul(0.02)).add(fine.mul(0.07)).add(lick.add(swell).mul(high.mul(0.5).add(0.5))).clamp(0.12, 1.0)
        return tone(pow(high.div(far), 0.62).oneMinus().max(0.0).mul(top).sub(smoothstep(0.82, 1.0, t).mul(0.2)), HOT, 0.65)
    } }
}
export const glow = { style, front: [-0.12, 0.004] }
