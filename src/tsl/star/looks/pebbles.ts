import { If, Loop, clamp, cos, dot, float, fract, max, min, mix, sin, smoothstep, sqrt, uint, vec3 } from 'three/tsl'
import type { NF, NV3, NV4 } from '../../common'
import { askew, hashCell, salted, swing } from '../noise'
import type { StarShared, SurfaceKnobs } from '../uniforms'
import { TAU, loopOrbit, orbit } from './parts'

const ICOSA_A = 0.5257311
const ICOSA_B = 0.8506508
type Axis = readonly [number, number, number]
const ICOSA: readonly Axis[] = [
    [0, ICOSA_A, ICOSA_B], [0, ICOSA_A, -ICOSA_B],
    [ICOSA_A, ICOSA_B, 0], [-ICOSA_A, ICOSA_B, 0],
    [ICOSA_B, 0, ICOSA_A], [ICOSA_B, 0, -ICOSA_A],
]

// Phases oscillate, so cells jostle in place and never slide across the star
const waveLayer = (
    p: NV3,
    pick: readonly [number, number, number, number],
    freqs: readonly [number, number, number, number],
    seeds: NV4,
    turn: NF,
): NF => {
    const comps = [seeds.x, seeds.y, seeds.z, fract(seeds.x.add(seeds.z).mul(1.618034))] as const
    let sum: NF | null = null
    for (let m = 0; m < 4; m += 1) {
        const axis = ICOSA[pick[m]!]!
        const dir = m % 2 === 0 ? 1 : -1
        const s = comps[m]!
        const phase = s.mul(TAU).add(sin(turn.mul(TAU * dir).mul(seeds.w).add(s.mul(TAU).add(m * 1.5707963))).mul(0.95))
        const term = cos(dot(p, vec3(axis[0], axis[1], axis[2])).mul(freqs[m]!).add(phase))
        sum = sum ? sum.add(term) : term
    }
    return sum!.mul(0.25)
}

export const pebbles = (at: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const freq = k.cells.mul(1.05).add(2.3).toVar()
    const warpPos = askew(at.mul(freq.mul(0.30))).toVar()
    const warpAmp = mix(1.1, 2.1, clamp(float(k.octaves).sub(1.0), 0.0, 1.0))
    const warp = vec3(
        swing(warpPos.add(orbit(u, 1, 0.42, 0.0)), salted(u, 23)),
        swing(warpPos.add(orbit(u, -1, 0.42, 2.1)).add(vec3(4.3, 1.7, 6.1)), salted(u, 24)),
        swing(warpPos.add(orbit(u, 1, 0.42, 4.2)).add(vec3(2.9, 7.3, 3.5)), salted(u, 25)),
    ).toVar()

    const p1 = askew(at.mul(freq).add(warp.mul(warpAmp))).toVar()
    const p2 = askew(p1).toVar()
    const p3 = askew(p2).toVar()
    const turn = fract(u.phase.mul(u.churns)).toVar()

    const s1 = hashCell(vec3(1.0, 2.0, 3.0), salted(u, 20)).toVar()
    const s2 = hashCell(vec3(4.0, 5.0, 6.0), salted(u, 21)).toVar()
    const s3 = hashCell(vec3(7.0, 8.0, 9.0), salted(u, 22)).toVar()

    const breathe = turn.mul(TAU).add(s1.x.mul(TAU)).toVar()
    const c1 = waveLayer(p1, [0, 2, 4, 1], [0.78, 0.85, 0.92, 0.98], s1, turn).add(sin(breathe).mul(0.13)).add(0.04).toVar()
    const c2 = waveLayer(p2, [1, 3, 5, 2], [0.97, 1.06, 1.14, 1.22], s2, turn).add(sin(breathe.add(2.0943951)).mul(0.13)).toVar()
    const c3 = waveLayer(p3, [0, 3, 4, 5], [1.18, 1.28, 1.38, 1.48], s3, turn).add(sin(breathe.add(4.1887902)).mul(0.13)).sub(0.04).toVar()

    const top1 = max(c1, max(c2, c3)).toVar()
    const bot = min(c1, min(c2, c3))
    const top2 = c1.add(c2).add(c3).sub(top1).sub(bot).toVar()
    const gap = max(top1.sub(top2), 0.0).toVar()

    const seamWidth = mix(0.11, 0.23, clamp(float(0.5).sub(top1.mul(0.9)).sub(warp.x.mul(0.35)), 0.0, 1.0)).toVar()
    const rawSeam = float(1.0).sub(smoothstep(0.0, seamWidth, gap)).toVar()
    const mergeLift = smoothstep(0.28, 0.62, top1.add(warp.x.mul(0.32)))
    const seam = rawSeam.mul(float(1.0).sub(mergeLift.mul(0.85))).toVar()
    const trough = float(1.0).sub(smoothstep(-0.18, 0.16, top1))
    const border = max(seam, trough.mul(0.92)).toVar()

    const cap = smoothstep(0.02, 0.52, top1).toVar()
    const plateau = cap.mul(float(1.45).sub(cap.mul(0.45))).toVar()

    const patch = swing(askew(at.mul(1.45)).add(orbit(u, -1, 0.24, 0.9)), salted(u, 26)).mul(0.24).mul(k.patches)

    const detailSum = float(0.0).toVar()
    const detailNormSq = float(0.0).toVar()
    const detailWeight = float(0.5).toVar()
    const detailAt = p1.mul(0.65).toVar()
    If(k.octaves.greaterThan(2), () => {
        Loop(k.octaves.sub(2), ({ i }) => {
            const fi = float(i).toVar()
            detailSum.addAssign(swing(detailAt.add(loopOrbit(u, fi, 0.4)), salted(u, 30).add(uint(i))).mul(detailWeight))
            detailNormSq.addAssign(detailWeight.mul(detailWeight))
            detailAt.assign(askew(detailAt).mul(2.07).add(vec3(3.3, 1.9, 5.1)))
            detailWeight.mulAssign(0.45)
        })
    })
    const detail = detailSum.div(sqrt(max(detailNormSq, 0.0001))).mul(0.08)

    const dark = max(k.threads.negate(), 0.0).toVar()
    const bright = max(k.threads, 0.0).toVar()
    const dome = plateau.mul(float(1.0).sub(seam.mul(dark).mul(0.42))).toVar()
    const calm = clamp(bright.mul(0.85), 0.0, 0.55)
    const cellTone = mix(dome, float(0.55).add(dome.sub(0.55).mul(0.45)), calm)
    const body = float(0.28).add(cellTone.mul(0.42)).add(patch).add(detail).toVar()
    const peak = smoothstep(0.60, 0.78, body).mul(0.16).mul(float(1.0).sub(border.mul(dark)))
    const shaded = body.add(peak).sub(border.mul(dark).mul(0.44)).add(dark.mul(0.05))
    const brightWisp = seam.mul(bright).mul(0.14)
    return clamp(shaded.add(brightWisp).sub(bright.mul(0.02)), 0.0, 1.0)
}
