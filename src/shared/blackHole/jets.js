import { If, abs, atan, clamp, cos, dot, exp, float, fract, length, max, min, select, smoothstep, sqrt, uint, vec2, vec3 } from 'three/tsl'
import { wrapNoise } from './noise.js'

const TAU = 2 * Math.PI
// Noise cells along a jet; the patterns move by whole multiples of this, which closes the loop
const ROWS = 16
const SPEED = 0.8
const PAST_END = 1.3

/* Around `axis`, across² = foot² + flare × along + opens × along² */
export const jetLight = (at, axis, above, depth, u) => {
    const light = float(-4.0).toVar()
    const [reach, foot, flare, opens] = [u.jet.x, u.jet.y, u.jet.z, u.jet.w]
    const along0 = at.x.mul(axis.x).add(at.y.mul(axis.y)).toVar()
    const off2 = dot(at, at).toVar()
    // Below 0 where the view goes down inside the cone. Near 0, the far root runs off to infinity.
    const a = axis.z.mul(axis.z).mul(opens.add(1.0)).oneMinus().toVar()
    a.assign(select(abs(a).lessThan(0.00001), float(0.00001), a))
    const b = axis.z.mul(along0.mul(opens.add(1.0)).add(flare.mul(0.5))).negate().toVar()
    const c = off2.sub(along0.mul(along0).mul(opens.add(1.0))).sub(flare.mul(along0)).sub(foot.mul(foot)).toVar()
    const inside = b.mul(b).sub(a.mul(c)).toVar()
    const salt = u.seed.add(uint(above ? 907 : 911)).toVar()
    const boost = max(float(1.0).sub(axis.z.mul(SPEED)), 0.05).log2().negate().mul(u.beaming).mul(0.45).toVar()
    const flat2 = axis.x.mul(axis.x).add(axis.y.mul(axis.y)).toVar()
    // From the jet's middle line on the screen, or from its middle point where it points at the viewer
    const aside2 = max(off2.sub(along0.mul(along0).div(max(flat2, 0.1))), 0.0).toVar()
    const ahead = clamp(along0.div(max(flat2, 0.01)), 0.0, reach).toVar()
    // Down the barrel the smallest turn moves every wall, so there the glare stands for the jet
    const barrel = smoothstep(0.975, 0.998, abs(axis.z)).toVar()
    const level = u.jetLight.sub(0.5).add(boost).toVar()
    If(inside.greaterThan(0.0).and(reach.greaterThan(1.0)), () => {
        const root = sqrt(inside).toVar()
        const middleAt = (along) => sqrt(clamp(aside2.div(max(foot.mul(foot).add(flare.mul(along)).add(along.mul(along).mul(opens)), 0.0001)).oneMinus(), 0.0, 1.0))
        // −b ± root without the loss where the two nearly cancel
        const sum = select(b.lessThan(0.0), root.sub(b), root.add(b).negate()).toVar()
        const other = c.div(select(abs(sum).lessThan(0.00001), float(0.00001), sum)).toVar()
        const wall = (front) => {
            const deep = select(b.lessThan(0.0), front ? sum.div(a) : other, front ? other : sum.div(a)).toVar()
            const along = along0.add(deep.mul(axis.z)).toVar()
            const middle = middleAt(along).toVar()
            const on = along.greaterThan(0.7).and(along.lessThan(reach.mul(PAST_END))).and(deep.greaterThan(depth)).toVar()
            const shine = float(-4.0).toVar()
            If(on, () => {
                const p = vec3(at, deep)
                const turn = atan(p.dot(u.across), p.dot(u.ahead)).div(TAU).add(1.0).toVar()
                const share = clamp(along.div(reach), 0.0, PAST_END).toVar()
                const rows = sqrt(share).mul(ROWS).toVar()
                const lean = turn.add(rows.mul(0.07)).toVar()
                const wide = wrapNoise(vec2(lean.mul(4.0), rows.mul(0.5).sub(u.jetFlow.mul(ROWS)).add(ROWS * 8)), vec2(4.0, ROWS), salt).sub(0.5).toVar()
                const fine = wrapNoise(vec2(lean.mul(16.0), rows.mul(1.15).sub(u.jetFlow.mul(ROWS * 2)).add(ROWS * 24)), vec2(16.0, ROWS), salt.add(uint(6))).sub(0.5).toVar()
                const twist = cos(turn.mul(2.0).add(rows.mul(0.26)).sub(u.jetFlow.mul(5.0)).add(wide.y.mul(0.24)).mul(TAU))
                const shock = fract(rows.mul(0.42).add(middle.oneMinus().mul(0.5)).sub(u.jetFlow.mul(6.0)).add(wide.x.mul(0.2))).toVar()
                const front = exp(shock.oneMinus().mul(-9.0)).add(exp(shock.mul(-30.0)))
                const knot = exp(shock.sub(0.62).mul(shock.sub(0.62)).mul(-55.0)).mul(middle).mul(u.knots)
                const start = smoothstep(0.8, 2.6, along).oneMinus()
                const torn = smoothstep(0.3, 1.0, share).toVar()
                const puffs = wide.x.mul(torn.mul(1.1).add(0.6)).add(fine.x.mul(torn.mul(1.5).add(0.9)))
                const fade = smoothstep(0.1, PAST_END, share).mul(1.45)
                const edge = middle.oneMinus().mul(middle.oneMinus()).mul(torn.mul(0.5).add(0.8))
                shine.assign(twist.mul(0.12).mul(torn.oneMinus()).add(puffs).add(front.mul(0.26)).add(knot).sub(fade).sub(edge).sub(start))
            })
            return shine
        }
        const near = wall(true).toVar()
        const back = wall(false).toVar()
        const near0 = clamp(max(along0, 0.0).div(reach), 0.0, 1.0).toVar()
        const spine = smoothstep(0.93, 1.0, middleAt(max(along0, 0.0))).mul(near0.oneMinus()).mul(0.3)
        light.assign(max(near, back.sub(near0.mul(0.4).add(0.1))).add(spine).add(near0.oneMinus().mul(0.32)).add(level).sub(barrel.mul(3.0)))
    })
    const size = reach.mul(0.2).toVar()
    const from = at.sub(vec2(axis.x, axis.y).mul(reach)).div(max(size, 0.1)).toVar()
    const far = length(from).toVar()
    If(far.lessThan(1.6).and(reach.greaterThan(1.0)).and(reach.mul(axis.z).add(size.mul(far.mul(-0.6).add(1.0))).greaterThan(depth)), () => {
        // Shrinks where the jet points at the viewer, because no direction is right there
        const way = vec2(axis.x, axis.y).div(max(sqrt(flat2), 0.25)).toVar()
        const flow = vec2(dot(from, vec2(way.y.negate(), way.x)), dot(from, way)).toVar()
        const slow = u.jetFlow.mul(ROWS).toVar()
        const wide = wrapNoise(vec2(flow.x.mul(1.6), flow.y.mul(1.3).sub(slow)).add(ROWS * 8), vec2(ROWS), salt.add(uint(13))).sub(0.5).toVar()
        const bent = vec2(flow.x.mul(3.1).add(flow.y.mul(1.9)).add(wide.y.mul(2.6)), flow.y.mul(2.7).sub(flow.x.mul(1.7)).add(wide.x.mul(2.2))).toVar()
        const mid = wrapNoise(bent.add(vec2(0.0, slow.negate())).add(ROWS * 24), vec2(ROWS), salt.add(uint(17))).sub(0.5).toVar()
        const fine = wrapNoise(vec2(bent.x.mul(2.3).add(mid.y.mul(1.6)), bent.y.mul(2.1).sub(slow.mul(2.0))).add(ROWS * 48), vec2(ROWS), salt.add(uint(23))).sub(0.5)
        const cloud = float(0.3).sub(far.mul(far).mul(0.4)).add(wide.x.mul(0.5)).add(mid.x.mul(1.1)).add(fine.x.mul(0.8)).add(abs(mid.y).mul(-0.5)).sub(smoothstep(1.0, 1.6, far).mul(1.6))
        const shine = cloud.mul(0.8).add(level.mul(0.6)).sub(barrel.mul(2.0)).toVar()
        If(shine.greaterThan(light), () => { ahead.assign(reach) })
        light.assign(max(light, shine))
    })
    const facing = smoothstep(0.8, 0.98, axis.z).toVar()
    If(facing.greaterThan(0.0).and(reach.greaterThan(1.0)), () => {
        const turn = atan(at.y, select(off2.lessThan(0.0001), float(1.0), at.x)).div(TAU).add(1.0).toVar()
        const rays = wrapNoise(vec2(turn.mul(22.0), sqrt(off2).mul(0.5).sub(u.jetFlow.mul(ROWS)).add(ROWS * 8)), vec2(22.0, ROWS), salt.add(uint(19))).x.sub(0.5)
        const glare = float(1.35).sub(sqrt(off2).mul(0.34)).add(rays.mul(min(sqrt(off2).mul(0.22), 0.5)))
        const shine = glare.mul(facing).sub(facing.oneMinus()).toVar()
        // What passes in front of the hole shows through the glare's dim rim
        If(shine.greaterThan(light), () => { ahead.assign(select(shine.greaterThan(0.5), reach, 0.0)) })
        light.assign(max(light, shine))
    })
    return vec2(light, ahead)
}
