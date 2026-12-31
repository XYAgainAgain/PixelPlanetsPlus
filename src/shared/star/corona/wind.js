import { If, abs, dot, float, max, mix, smoothstep, vec2 } from 'three/tsl'
import { solidNoise } from '../../noise.js'
import { fraction } from '../numbers.js'
import { askew, salted } from '../parts.js'
import { ease, mix as blend } from '../prominences/curve.js'
import { createStream, unbox } from './parts.js'
import { HOT, spill, tone } from './tones.js'

const OUTFLOWS = 8
// Share of the reach the gas gets to between outflows
const LULL = 0.1

const style = (source, front) => {
    const { star: { seed }, knobs: c } = source
    const spokesAt = createStream(source, 9, 1.4, 0.16, 1)
    const knotsAt = createStream(source, 16, 2.8, 0.75, 2)
    // xy: direction, z: 1/half-width, w: share of the reach
    const outflows = source.quads(OUTFLOWS, (at, i, roots) => {
        const { any, ...root } = roots[i]
        const main = roots[0]
        const lean = source.gaze(root)
        const side = (root.x * main.x + root.y * main.y + root.z * main.z + 1) / 2
        const far = blend(0.42, 1.1, side) * blend(0.75, 1, i ? fraction(any * 5.3) : 1) * ease(0.05, 0.45, lean.short)
        at.set(lean.x / lean.short, lean.y / lean.short, 1 / blend(0.2, 0.48, fraction(any * 9.1)), Math.max(far, 0.001))
    })
    return { paint: (place) => {
        const { at, t, h } = place
        const way = at.div(h.add(1.0)).toVar()
        const open = float(LULL).toVar()
        for (const one of outflows) {
            const off = dot(way, vec2(one.y, one.x.negate())).mul(one.z).toVar()
            If(dot(way, one.xy).greaterThan(0.0).and(abs(off).lessThan(1.0)), () => { open.assign(max(open, off.mul(off).oneMinus().sqrt().mul(one.w))) })
        }
        const far = max(t, 0.0).div(open).toVar()
        const heat = float(-1.0).toVar()
        If(far.lessThan(1.25), () => {
            const bar = mix(0.17, 0.56, far.sqrt()).sub(c.pulse.mul(0.1)).add(smoothstep(0.05, 0.3, open).oneMinus().mul(0.12))
            const gas = solidNoise(askew(spokesAt(place)), salted(seed, 66)).mul(0.55).sub(bar).toVar()
            // Below this the knots can't lift the gas into view
            If(gas.greaterThan(-0.45), () => { heat.assign(gas.add(solidNoise(unbox(knotsAt(place)), salted(seed, 67)).mul(0.45)).mul(mix(1.3, 2.9, c.strength))) })
        })
        if (front) return spill(heat.min(1.1).add(0.15).add(h.mul(5.0)))
        return tone(heat.sub(smoothstep(0.75, 0.95, t).mul(1.6)).sub(smoothstep(0.9, 1.25, far)), HOT)
    } }
}
export const wind = { style, front: [-0.16, 0.004] }
