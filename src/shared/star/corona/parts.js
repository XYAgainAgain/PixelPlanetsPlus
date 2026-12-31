import { cos, log, max, sin } from 'three/tsl'
import { askew } from '../parts.js'

export const unbox = (at) => {
    const bent = at.add(sin(at.yzx.mul(1.9)).mul(0.5)).toVar()
    return askew(bent.add(sin(bent.zxy.mul(3.7)).mul(0.17)))
}

export const createStream = (source, freq, tube, stretch, laps) => {
    const flow = source.live(() => (laps ? source.clock(laps) * Math.PI : 0))
    const { tip, grip } = source.star
    const toViewer = source.liveTriple((value) => { value.set(-Math.cos(tip.value) * Math.sin(grip.value), -Math.sin(tip.value), Math.cos(tip.value) * Math.cos(grip.value)) })
    return ({ h, still }) => {
        const half = log(max(h.add(1.0), 0.0001)).mul(Math.sqrt(freq * freq - tube * tube) * stretch / tube / 2).sub(flow).toVar()
        const c = cos(half).toVar()
        const s = sin(half).mul(Math.sqrt((freq + tube) / (freq - tube))).toVar()
        const whole = c.mul(c).add(s.mul(s)).toVar()
        return still.mul(c.mul(c).sub(s.mul(s)).div(whole).mul(tube).add(freq)).add(toViewer.mul(c.mul(s).mul(2 * tube).div(whole)))
    }
}
