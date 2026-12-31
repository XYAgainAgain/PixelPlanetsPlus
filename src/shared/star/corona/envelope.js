import { If, abs, float, length, max, mix, sin, smoothstep, vec2 } from 'three/tsl'
import { solidNoise } from '../../noise.js'
import { fraction } from '../numbers.js'
import { askew, salted } from '../parts.js'
import { ease, mix as blend } from '../prominences/curve.js'
import { unbox } from './parts.js'
import { HOT, tone } from './tones.js'

const KNOTS = 5

const style = (source, front, soft) => {
    const { star, knobs: c } = source
    const broadAt = source.orbit(1, 0.4)
    const fineAt = source.orbit(-1, 0.5)
    const lean = source.live(() => Math.max(source.pole(), 0.05))
    // The top pole faces the viewer at a positive tip, and y runs down
    const side = source.live(() => (star.tip.value > 0 ? -1 : 1))
    // Up close, the far jet looks shorter than the near one
    const shrink = star.near && !front ? source.live(() => lean.value / Math.max(source.pole(-1), 0.05)) : null
    const stray = source.live(() => Math.sin(source.clock(1, 0.3) * 2 * Math.PI) * 0.02)
    const flow = source.live(() => source.clock(2, 0) * 2 * Math.PI)
    const slim = source.live(() => Math.min(1, c.reach.value * 1.6))
    // x: distance along the jet, y: 1/size, z: heat
    const knots = Array.from({ length: KNOTS }, (_, i) => source.liveTriple((value) => {
        const one = fraction(i * 0.618)
        const life = source.clock(2, i / KNOTS + one * 0.12)
        const size = Math.max((life * 0.06 + 0.03) * (one * 0.9 + 0.55) * slim.value * ease(0, 0.12, life), 0.0001)
        // Near Tip 0 the front knots go out, because the front jet changes poles there
        const shown = front ? ease(0, 0.1, Math.abs(Math.sin(star.tip.value))) : 1
        value.set((1 + life * 0.86 * c.reach.value) * lean.value, 1 / size, blend(0.45, 0.2, life) - ease(0.8, 1, life) + ease(0, 0.06, life) + shown - 2)
    }))
    const paint = ({ at, t, h, rim, still }) => {
        const heat = float(-1.0).toVar()
        if (!front) {
            const broad = solidNoise(unbox(rim.mul(h.add(1.0).mul(1.7)).add(broadAt)), salted(star.seed, 70))
            const haze = broad.mul(0.6).sub(mix(0.28, 0.62, t)).sub(smoothstep(0.5, 1.0, t).mul(0.6)).toVar()
            // Below this the fine noise can't lift the haze into view
            If(haze.greaterThan(-0.4), () => {
                const fine = solidNoise(askew(still.mul(h.add(1.0))).mul(4.6).add(fineAt), salted(star.seed, 71))
                heat.assign(haze.add(fine.mul(0.4)).mul(1.15))
            })
        }
        const down = (front ? at.y.mul(side) : abs(at.y)).toVar()
        if (shrink) down.mulAssign(at.y.mul(side).lessThan(0.0).select(shrink, 1.0))
        const far = down.div(lean).sub(1.0).div(c.reach).toVar()
        const across = abs(at.x.add(stray.mul(far.max(0.0)))).toVar()
        If(down.greaterThan(front ? -0.1 : 0.0).and(across.lessThan(0.2)), () => {
            const wide = far.max(0.0).mul(0.03).add(0.016).mul(slim).toVar()
            If(far.greaterThan(front ? 0.0 : -0.1).and(across.lessThan(wide)), () => {
                const gaps = sin(far.mul(26.0).sub(flow)).mul(0.5).add(0.5).mul(smoothstep(0.25, 0.8, far)).mul(0.7)
                const inner = across.div(wide).oneMinus().toVar()
                const jet = inner.mul(0.3).add(mix(0.32, 0.08, far)).sub(smoothstep(0.75, 1.0, far)).sub(gaps)
                heat.assign(max(heat, soft ? jet.mul(smoothstep(0.0, 0.5, inner)) : jet))
            })
            for (const one of knots) {
                const nose = down.sub(one.x).mul(one.y).toVar()
                const long = nose.greaterThan(0.0).select(nose, nose.div(lean.mul(1.3).add(1.0)))
                const knot = length(vec2(across.mul(one.y), long)).oneMinus().toVar()
                If(knot.greaterThan(0.0), () => {
                    const lit = knot.mul(0.55).add(one.z)
                    heat.assign(max(heat, soft ? lit.mul(smoothstep(0.0, 0.4, knot)) : lit))
                })
            }
        })
        return tone(heat.mul(mix(0.6, 1.2, c.strength).add(c.pulse.mul(0.12))), HOT)
    }
    const rooms = front ? source.rooms((add) => {
        // The longest tail, which passes the center when the jet points at the viewer
        const low = Math.max(0, lean.value * 0.83 - 0.14)
        add({ angle: side.value * Math.PI / 2, span: low < 0.2 ? Math.PI : Math.asin(0.2 / low) + 0.05, low, high: Math.min((1 + c.reach.value) * lean.value + 0.15, 1.01) })
    }) : null
    return rooms ? { paint, rooms, only: (at) => at.y.mul(side).greaterThan(-0.1).and(abs(at.x).lessThan(0.2)) } : { paint }
}
export const envelope = { style, front: [-1.001, 0] }
