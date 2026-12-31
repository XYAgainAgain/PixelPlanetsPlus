import { If, Loop, abs, clamp, dot, float, int, max, min, mix, select, smoothstep, sqrt, vec2, vec3, vec4 } from 'three/tsl'
import { swing } from './noise.js'

export const beamLight = (ray, axis, beam, steps) => {
    const { from: a, way: b, at = (t) => a.add(b.mul(t)) } = ray
    const light = float(0.0).toVar()
    const middle = vec3(0.0).toVar()
    const sa = dot(a, axis).toVar()
    const steep = dot(b, axis).toVar()
    const sb = select(steep.lessThan(0.0), min(steep, -0.0001), max(steep, 0.0001)).toVar()
    const k = beam.spread
    const foot = beam.star.mul(0.9)
    const wide = beam.foot.add(k.mul(sa.sub(foot))).toVar()
    const atFoot = foot.sub(sa).div(sb).toVar()
    const atTip = beam.length.sub(sa).div(sb).toVar()
    const lo = max(min(atFoot, atTip), ray.behind).toVar()
    const hi = max(atFoot, atTip).toVar()
    // Inside the cone where A t² + 2 B t + C < 0
    const raw = dot(b, b).sub(sb.mul(sb).mul(k.mul(k).add(1.0))).toVar()
    const A = select(abs(raw).lessThan(0.0001), float(0.0001), raw).toVar()
    const B = dot(a, b).sub(sb.mul(sa.add(k.mul(wide)))).toVar()
    const C = dot(a, a).sub(sa.mul(sa)).sub(wide.mul(wide)).toVar()
    const root = B.mul(B).sub(A.mul(C)).toVar()
    If(root.greaterThan(0.0), () => {
        const r = sqrt(root).toVar()
        const one = B.negate().sub(r).div(A).toVar()
        const two = B.negate().add(r).div(A).toVar()
        If(A.greaterThan(0.0), () => {
            lo.assign(max(lo, one))
            hi.assign(min(hi, two))
        }).ElseIf(sb.greaterThan(0.0), () => { lo.assign(max(lo, one)) }).Else(() => { hi.assign(min(hi, two)) })
    }).ElseIf(A.greaterThan(0.0), () => { hi.assign(lo.sub(1.0)) })
    if (ray.eye) hi.assign(min(hi, ray.eye))
    If(hi.greaterThan(lo), () => {
        const step = hi.sub(lo).div(float(steps)).toVar()
        const sum = vec4(0.0).toVar()
        Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, ({ i }) => {
            const q = at(lo.add(step.mul(float(i).add(0.5)))).toVar()
            const s = dot(q, axis).toVar()
            const w = beam.foot.add(k.mul(s.sub(foot))).max(0.001).toVar()
            const inside = max(float(1.0).sub(dot(q, q).sub(s.mul(s)).div(w.mul(w))), 0.0)
            const left = clamp(float(1.0).sub(s.sub(foot).div(beam.length.sub(foot))), 0.0, 1.0).toVar()
            const glow = inside.mul(left.mul(1.7).min(1.0)).mul(left.mul(0.45).add(0.55)).div(w).toVar()
            sum.addAssign(vec4(q.mul(glow), glow))
        })
        light.assign(sum.w.mul(step))
        middle.assign(sum.xyz.div(max(sum.w, 0.00001)))
    })
    return { light, middle }
}

export const beamNearness = (toward, flare) => toward.mul(0.45).add(0.9).add(select(toward.greaterThan(0.0), flare.mul(1.6), 0.0))

export const beamGrain = (at, across, axis, side, beam, flow, salt) => {
    const s = dot(at, axis).toVar()
    const w = beam.foot.add(beam.spread.mul(s.sub(beam.star.mul(0.9)))).max(0.01).toVar()
    const out = vec2(dot(at, across.x), dot(at, across.z)).div(w).toVar()
    const knots = swing(vec3(out.mul(0.7).add(side * 9), s.mul(11.0).sub(flow.mul(6.0))), salt)
    const threads = swing(vec3(out.mul(2.6).add(side * 5), s.mul(4.0).sub(flow.mul(3.0))), salt)
    return knots.mul(0.75).add(threads.mul(0.55))
}

export const beamValue = (light, noise, grain, pulse) => {
    const grainy = grain.mul(1.9).mul(noise).add(1.0).max(0.4)
    // Capped before the grain, so a beam seen end-on keeps its texture
    const bright = min(light.mul(pulse.mul(0.8).add(3.2)), 4.4)
    return bright.mul(grainy).add(0.15)
}

export const nearDim = (distance, amount) => mix(1.0, smoothstep(0.1, 1.1, distance).mul(0.75).add(0.25), amount)
