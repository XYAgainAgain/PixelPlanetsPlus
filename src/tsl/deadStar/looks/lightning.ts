import { Vector3 } from 'three/webgpu'
import { abs, dot, float, fract, max, select, smoothstep, sqrt } from 'three/tsl'
import type { NF, NV3, NV4 } from '../../common'
import { fraction } from '../../star/motion'
import { cellAt } from '../../star/pose'
import { ease, mix as mixed } from '../../star/prominences/growth'
import { saltAt } from '../tables'
import type { Crust } from './contract'
import { hotSpots, shockAt } from './parts'

const tri = (x: NF): NF => abs(fract(x).sub(0.5)).mul(4.0).sub(1.0)
const triSlope = (x: NF): NF => select(fract(x).lessThan(0.5), 4.0, -4.0)
const TRUNKS = [
    { off: 0.18, gate: 0.02, bias: [0.15, 0.3, 0.92] },
    { off: 0.51, gate: 0.22, bias: [0.8, -0.35, -0.5] },
    { off: 0.84, gate: 0.42, bias: [-0.85, 0.05, -0.45] },
] as const

const boltHit = (
    at: NV3, mid: NV3, dir: NV3, side: NV3, halfLen: NF, halfW: NF, minW: NF,
    reach: NF, power: NF, f1: NF, p1: NF, amp: NF,
) => {
    const u = dot(at, dir).div(halfLen).toVar()
    const t = u.mul(0.5).add(0.5).toVar()
    const ph1 = t.mul(f1).add(p1).toVar()
    const ph2 = t.mul(f1.mul(2.1)).add(p1.mul(1.7)).toVar()
    const zig = tri(ph1).mul(amp).add(tri(ph2).mul(amp.mul(0.24)))
    const dzdt = triSlope(ph1).mul(f1).mul(amp).add(triSlope(ph2).mul(f1.mul(2.1)).mul(amp.mul(0.24)))
    const slope = dzdt.div(halfLen.mul(2.0))
    const dist = abs(dot(at, side).sub(zig)).div(sqrt(float(1.0).add(slope.mul(slope)))).toVar()
    const w = max(halfW.mul(float(1.0).sub(t.clamp(0.0, 1.0).mul(0.58))), minW).toVar()
    const facing = dot(at, mid).toVar()
    const lit = power.greaterThan(0.16)
    // Star radii past either end
    const past = max(max(t.negate(), t.sub(reach)), 0.0).mul(halfLen).mul(2.0).toVar()
    const on = lit.and(facing.greaterThan(0.0)).and(past.equal(0.0))
    // The white core widens with the light, so it never pops in whole
    const heart = select(dist.lessThan(w.mul(0.45).mul(smoothstep(0.36, 0.66, power))), 1.0, 0.5)
    const line = select(on.and(dist.lessThanEqual(w)), heart, 0.0)
    const glow = select(lit, smoothstep(w.mul(0.4), w.mul(9.5), sqrt(dist.mul(dist).add(past.mul(past)))).oneMinus(), 0.0).mul(smoothstep(0.0, 0.25, facing)).mul(power.clamp(0.0, 1.0))
    return { line, glow }
}

// Seconds: the shortest rise of a strike's light, and the least between strikes
const RISE = 0.55
const CYCLE = 2

const corner = (x: number): number => Math.abs(fraction(x) - 0.5) * 4 - 1
export const lightning: Crust = (u, k, table) => {
    const bolts = table(TRUNKS.length * 7, (rows) => {
        const cycles = Math.min(u.churns.value, Math.max(1, Math.floor(u.seconds.value / CYCLE)))
        const rise = RISE * cycles / u.seconds.value
        TRUNKS.forEach(({ off, gate: opens, bias }, i) => {
            const [a, b, c, d] = cellAt(i + 1, 5, 11, saltAt(u, 320))
            const [e, f, g] = [fraction(a * 5.3), fraction(b * 7.1), fraction(c * 11.7)]
            const beside = (from: Vector3, way: Vector3): Vector3 => way.addScaledVector(from, -way.dot(from)).normalize()
            const mid = new Vector3(...bias).add(new Vector3(a, b, c).subScalar(0.5).multiplyScalar(0.85)).normalize()
            const dir = beside(mid, new Vector3(e, f, g).subScalar(0.4997))
            const side = new Vector3().crossVectors(mid, dir).normalize()
            const half = mixed(0.62, 0.78, d)

            const age = fraction(u.phase.value * cycles + off)
            const retract = 1 - ease(0.42, 0.8, age)
            const dip = ease(0.28, 0.34, age) * (1 - ease(0.34, 0.4, age))
            const gate = ease(opens, opens + 0.1, k.open.value)
            const lit = ease(0, Math.max(0.025, rise), age) * retract * (1 - dip * 0.32) * gate

            // `across` mirrors the zigzag in boltHit, so the fork starts on the trunk
            const [bend, start, root] = [mixed(1.5, 2.1, e), a * 6, mixed(0.28, 0.62, f)]
            const across = corner(root * bend + start) * 0.085 + corner(root * bend * 2.1 + start * 1.7) * 0.02
            const from = mid.clone().addScaledVector(dir, (root * 2 - 1) * half).addScaledVector(side, across).normalize()
            const angle = mixed(0.55, 0.86, g) * (i === 1 ? -1 : 1)
            const way = beside(from, dir.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle)))
            const long = mixed(0.28, 0.42, fraction(d * 13.3))
            const forkMid = from.clone().addScaledVector(way, long).normalize()
            const forkDir = beside(forkMid, way.clone())
            const forkSide = new Vector3().crossVectors(forkMid, forkDir).normalize()
            ;[[...mid.toArray(), half], [...dir.toArray(), lit], [...side.toArray(), Math.min(ease(0, Math.max(0.1, rise), age), retract) * gate], [bend, start, mixed(1.4, 2, b), g * 5],
                [...forkMid.toArray(), long], [...forkDir.toArray(), root], [...forkSide.toArray(), 0]].forEach((row, at) => { rows[i * 7 + at]!.fromArray(row) })
        })
    })
    return (at) => {
        const shock = shockAt(at, u).toVar()
        const minW = float(2.6).div(u.pixels).min(0.1).toVar()
        const trunkW = max(float(0.032).mul(k.open.mul(0.55).add(0.65)), float(4.6).div(u.pixels).min(0.16)).toVar()
        const quake = shock.x.mul(1.45).add(shock.y.mul(0.95)).toVar()
        const line = float(0.0).toVar()
        const glow = float(0.0).toVar()

        TRUNKS.forEach((_, i) => {
            const [mid, dir, side, kinks, forkMid, forkDir, forkSide] = [0, 1, 2, 3, 4, 5, 6].map((row) => bolts.element(i * 7 + row)) as unknown as [NV4, NV4, NV4, NV4, NV4, NV4, NV4]
            const power = max(dir.w, quake).clamp(0.0, 1.3).toVar()
            const reach = max(side.w, smoothstep(0.04, 0.35, quake)).toVar()
            const trunk = boltHit(at, mid.xyz, dir.xyz, side.xyz, mid.w, trunkW, minW, reach, power, kinks.x, kinks.y, float(0.085))
            line.assign(max(line, trunk.line))
            glow.assign(max(glow, trunk.glow))
            const fork = boltHit(at, forkMid.xyz, forkDir.xyz, forkSide.xyz, forkMid.w, trunkW.mul(0.68), minW.mul(0.85),
                smoothstep(forkDir.w, forkDir.w.add(0.2), reach), power, kinks.z, kinks.w, float(0.055))
            line.assign(max(line, fork.line))
            glow.assign(max(glow, fork.glow.mul(0.8)))
        })

        return {
            heat: float(0.1).add(glow.mul(0.46)).add(hotSpots(at, k).mul(0.38)).add(shock.y.mul(0.34)).clamp(0.0, 1.0),
            line,
        }
    }
}
