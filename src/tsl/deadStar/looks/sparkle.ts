import { abs, atan, float, floor, fract, int, max, mix, pow, select, smoothstep } from 'three/tsl'
import { cellAt } from '../../star/pose'
import { mix as mixed } from '../../star/prominences/growth'
import { saltAt } from '../tables'
import type { Glow } from './contract'

export const sparkle: Glow = (u, k, table) => {
    // Rows 0–3 are the primary wheel's, 4–7 the secondary's: length, sideways nudge, light
    const needles = table(8, (rows) => {
        rows.forEach((row, i) => {
            const [slot, first] = [i % 4, i < 4]
            const [a, b, c] = cellAt(slot, first ? 1 : 2, 0, saltAt(u, first ? 330 : 331))
            const long = first ? slot ? mixed(0.2, 0.68, a * a) : mixed(0.86, 0.99, a) : slot ? mixed(0.16, 0.54, a * a) : mixed(0.7, 0.88, a)
            row.set(long, (b - 0.5) * 0.36, first ? slot ? mixed(0.45, 0.82, c) : mixed(0.85, 1, c) : mixed(0.38, 0.75, c), 0)
        })
    })
    return ({ t, at }) => {
        const turn = atan(at.y, at.x).div(2 * Math.PI).add(0.5).toVar()
        const step = fract(u.phase.mul(u.churns)).toVar()
        // Capped, so a needle on a tiny ball stays inside its slot
        const onePx = float(2.6).div(u.pixels).min(0.14).toVar()

        // Primary wheel: 3-fold, so 1/3 turn per churn closes the loop; slot 0 is the long needle
        const posA = fract(turn.add(step.div(3.0)).mul(3.0)).mul(4.0).toVar()
        const idxA = floor(posA).toVar()
        const locA = fract(posA).sub(0.5).toVar()
        const needleA = needles.element(int(idxA)).toVar()
        const heroA = idxA.lessThan(0.5)
        const [reachA, jitterA, brightA] = [needleA.x, needleA.y, needleA.z]
        const alongA = t.div(max(reachA, 0.05)).clamp(0.0, 1.0)
        const halfA = mix(max(select(heroA, 0.1, 0.075), onePx.mul(2.3)), onePx, pow(alongA, 0.72)).toVar()
        const beamA = smoothstep(halfA.mul(0.18), halfA, abs(locA.sub(jitterA))).oneMinus()
        const tipA = smoothstep(reachA.mul(0.28), reachA, t).oneMinus()
        const rayA = beamA.mul(tipA).mul(brightA).mul(pow(max(t.oneMinus(), 0.0), select(heroA, 0.32, 0.55))).toVar()

        // Secondary wheel: 4-fold, the other way
        const posB = fract(turn.sub(step.div(4.0)).mul(4.0)).mul(4.0).toVar()
        const idxB = floor(posB).toVar()
        const locB = fract(posB).sub(0.5).toVar()
        const needleB = needles.element(int(idxB).add(4)).toVar()
        const [reachB, jitterB, brightB] = [needleB.x, needleB.y, needleB.z]
        const alongB = t.div(max(reachB, 0.05)).clamp(0.0, 1.0)
        const halfB = mix(max(float(0.068), onePx.mul(1.9)), onePx.mul(0.85), pow(alongB, 0.75)).toVar()
        const beamB = smoothstep(halfB.mul(0.18), halfB, abs(locB.sub(jitterB))).oneMinus()
        const tipB = smoothstep(reachB.mul(0.32), reachB, t).oneMinus()
        const rayB = beamB.mul(tipB).mul(brightB).mul(pow(max(t.oneMinus(), 0.0), 0.58)).toVar()

        const halo = pow(max(t.oneMinus(), 0.0), 7.2).mul(0.92)
        const body = max(halo, max(rayA, rayB))
        return body.mul(k.strength.mul(0.72).add(0.28)).sub(t.mul(0.03))
    }
}
