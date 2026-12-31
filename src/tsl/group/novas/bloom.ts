import { Vector4 } from 'three/webgpu'
import { If, Loop, abs, dot, float, int, length, max, min, normalize, sin, smoothstep, sqrt, uint, uniform, uniformArray, vec3, vec4 } from 'three/tsl'
import { createRng } from '../../../rng'
import type { NF, NV2, NV3, NV4, UF } from '../../common'
import { SLOTS } from '../../star/spec'
import { solidNoise } from '../../star/noise'
import { ease, mix as blend } from '../../star/prominences/growth'
import type { NovaLook, NovaSkin } from '../contract'
import { stepped } from '../paint'

const slots = (...names: readonly typeof SLOTS[number][]) => names.map((name) => SLOTS.indexOf(name))
const COOL = slots('White-hot', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein', 'Spot core')
const WARM = slots('White-hot', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein', 'Spot core')

type V3 = readonly [number, number, number]

const ARCHETYPES = [
    { base: [1.0, 0.08, 0.12] as const, onset: [0.0, 0.03], span: [0.28, 0.36], d0: 0.14, d1: [0.46, 0.54], l0: 0.4, l1: [0.38, 0.43], w0: 0.38, w1: [0.36, 0.42], amp: 0.24, fury: [0.02, 0.16] },
    { base: [-0.36, 0.84, 0.4] as const, onset: [0.03, 0.08], span: [0.3, 0.4], d0: 0.12, d1: [0.44, 0.52], l0: 0.36, l1: [0.36, 0.42], w0: 0.34, w1: [0.33, 0.38], amp: 0.24, fury: [0.26, 0.44] },
    { base: [0.22, -0.68, 0.7] as const, onset: [0.0, 0.02], span: [0.22, 0.3], d0: 0.12, d1: [0.34, 0.41], l0: 0.36, l1: [0.33, 0.38], w0: 0.38, w1: [0.38, 0.44], amp: 0.24, fury: [0.0, 0.12] },
    { base: [0.18, 0.34, -0.92] as const, onset: [0.02, 0.07], span: [0.26, 0.36], d0: 0.12, d1: [0.36, 0.43], l0: 0.32, l1: [0.3, 0.36], w0: 0.36, w1: [0.36, 0.42], amp: 0.25, fury: [0.04, 0.2] },
    { base: [-0.66, -0.52, -0.44] as const, onset: [0.0, 0.02], span: [0.2, 0.28], d0: 0.08, d1: [0.16, 0.24], l0: 0.32, l1: [0.28, 0.34], w0: 0.32, w1: [0.29, 0.35], amp: 0.22, fury: [0.18, 0.36] },
    { base: [-0.3, 0.28, 0.91] as const, onset: [0.12, 0.19], span: [0.3, 0.4], d0: 0.08, d1: [0.48, 0.56], l0: 0.18, l1: [0.34, 0.4], w0: 0.15, w1: [0.23, 0.29], amp: 0.25, fury: [0.28, 0.46] },
    { base: [0.56, -0.74, -0.34] as const, onset: [0.18, 0.26], span: [0.3, 0.42], d0: 0.08, d1: [0.44, 0.53], l0: 0.16, l1: [0.31, 0.37], w0: 0.14, w1: [0.2, 0.26], amp: 0.25, fury: [0.2, 0.38] },
    { base: [-0.52, 0.46, -0.68] as const, onset: [0.07, 0.14], span: [0.3, 0.4], d0: 0.1, d1: [0.38, 0.46], l0: 0.24, l1: [0.25, 0.31], w0: 0.24, w1: [0.26, 0.32], amp: 0.24, fury: [0.04, 0.22] },
] as const

const MASSES = ARCHETYPES.length
const MASS_STRIDE = 4
const CHUNKS = 16
const CHUNK_STRIDE = 2
const EYE_RADII = 3.25
const BOUND_RADIUS = 0.95

const unit = ([x, y, z]: V3): V3 => {
    const len = Math.hypot(x, y, z) || 1
    return [x / len, y / len, z / len]
}

const roll = (salt: number) => {
    const { next, gauss } = createRng(salt * 7919 + 41)
    const e0 = unit([gauss(), gauss(), gauss()])
    const raw: V3 = [gauss(), gauss(), gauss()]
    const d = raw[0] * e0[0] + raw[1] * e0[1] + raw[2] * e0[2]
    const e1 = unit([raw[0] - d * e0[0], raw[1] - d * e0[1], raw[2] - d * e0[2]])
    const e2: V3 = [e0[1] * e1[2] - e0[2] * e1[1], e0[2] * e1[0] - e0[0] * e1[2], e0[0] * e1[1] - e0[1] * e1[0]]
    const span = ([lo, hi]: readonly [number, number]): number => blend(lo, hi, next())
    const toWorld = ([bx, by, bz]: V3): V3 => unit([
        bx * e0[0] + by * e1[0] + bz * e2[0],
        bx * e0[1] + by * e1[1] + bz * e2[1],
        bx * e0[2] + by * e1[2] + bz * e2[2],
    ])
    const masses = ARCHETYPES.map((a) => ({
        dir: toWorld([a.base[0] + (next() - 0.5) * 0.42, a.base[1] + (next() - 0.5) * 0.42, a.base[2] + (next() - 0.5) * 0.42]),
        off: [next() * 24 - 12, next() * 24 - 12, next() * 24 - 12] as const,
        onset: span(a.onset), span: span(a.span), d0: a.d0, d1: span(a.d1),
        l0: a.l0, l1: span(a.l1), w0: a.w0, w1: span(a.w1), amp: a.amp, fury: span(a.fury),
    }))
    const chunks = Array.from({ length: CHUNKS }, (_, idx) => {
        const tier = idx < 4 ? 0 : idx < 10 ? 1 : 2
        return {
            dir: toWorld(unit([gauss() + (idx < 6 ? 0.55 : -0.15), gauss(), gauss()])),
            onset: blend(0.02, 0.26, next()),
            span: blend(0.24, 0.54, next()),
            reach: tier === 0 ? blend(0.82, 0.93, next()) : tier === 1 ? blend(0.74, 0.93, next()) : blend(0.68, 0.935, next()),
            radius: tier === 0 ? blend(0.024, 0.038, next()) : tier === 1 ? blend(0.014, 0.023, next()) : blend(0.008, 0.013, next()),
            trail: tier === 0 ? blend(0.16, 0.28, next()) : blend(0.11, 0.23, next()),
            warm: next(),
        }
    })
    return { masses, chunks }
}

const shellAt = (age: number, star: number): number =>
    blend(star, 0.98, 1 - Math.pow(1 - Math.min(1, Math.max(0, age)), 5.8))

// 0 in a crease, 1 on a dome
const evalBillow = (p: NV3, off: NV3): NF => {
    const q0 = p.mul(3.4).add(off).toVar()
    const w = vec3(
        sin(q0.y.mul(1.13).add(q0.z.mul(0.87))),
        sin(q0.z.mul(1.07).sub(q0.x.mul(0.93))),
        sin(q0.x.mul(0.97).add(q0.y.mul(1.19))),
    )
    const q = q0.add(w.mul(0.42)).toVar()
    const u1 = sin(dot(q, vec3(1.17, 0.73, -0.89)))
        .add(sin(dot(q, vec3(-0.83, 1.21, 0.67))))
        .add(sin(dot(q, vec3(0.61, -0.79, 1.27))))
        .mul(1 / 6).add(0.5).clamp(0.0, 1.0)
    const inv1 = float(1.0).sub(u1).toVar()
    const u2 = sin(dot(q, vec3(2.31, -1.67, 1.43)))
        .add(sin(dot(q, vec3(-1.51, 2.19, -1.83))))
        .mul(0.25).add(0.5).clamp(0.0, 1.0)
    const inv2 = float(1.0).sub(u2).toVar()
    return float(1.0).sub(inv1.mul(inv1)).mul(0.68).add(float(1.0).sub(inv2.mul(inv2)).mul(0.32))
}

const evalMassG = (p: NV3, m0: NV4, m1: NV4, m2: NV4, m3: NV4): NF => {
    const rel = p.sub(m0.xyz).toVar()
    const par = dot(rel, m1.xyz).toVar()
    const qVal = dot(rel, rel).mul(m2.x).add(par.mul(par).mul(m2.y))
    return sqrt(max(qVal, 0.0)).sub(float(1.0).add(m0.w.mul(evalBillow(p, m3.xyz).mul(2.0).sub(1.0))))
}

export default {
    reach: 1.0,
    flash: (age) => ease(0, 0.15, age) * (1 - ease(0.22, 0.7, age)),
    shell: shellAt,
    edge: shellAt,
    paint: ({ at, rank, meet }, { age, star, salt, turn, colors, donor }, front): NovaSkin => {
        let known = { salt: NaN, data: roll(0) }
        const rolled = () => {
            if (known.salt !== salt.value) known = { salt: salt.value, data: roll(salt.value) }
            return known.data
        }
        const massSlots = Array.from({ length: MASSES * MASS_STRIDE }, () => new Vector4())
        const chunkSlots = Array.from({ length: CHUNKS * CHUNK_STRIDE }, () => new Vector4())
        const massData = uniformArray<'vec4'>(massSlots, 'vec4')
        const chunkData = uniformArray<'vec4'>(chunkSlots, 'vec4')

        const sync = (): number => {
            const t = age.value
            const sh = shellAt(t, star.value)
            const eye = Math.max(EYE_RADII, 1.4 / Math.max(sh, 0.06))
            const { masses, chunks } = rolled()
            for (let i = 0; i < MASSES; i += 1) {
                const s = masses[i]!
                const grow = ease(s.onset, Math.min(1, s.onset + s.span), t)
                const drift = ease(s.onset, 1, t)
                const longR = Math.max(0.05, blend(s.l0, s.l1, grow))
                const wideR = Math.max(0.05, blend(s.w0, s.w1, grow))
                const sOut = 1 + s.amp
                const sIn = 1 - s.amp
                const dist = Math.min(blend(s.d0, s.d1, grow * 0.85 + drift * 0.15), Math.max(0, 0.94 - Math.max(longR, wideR) * sOut))
                const invW2 = 1 / (wideR * wideR)
                const base = i * MASS_STRIDE
                massSlots[base]!.set(s.dir[0] * dist, s.dir[1] * dist, s.dir[2] * dist, s.amp)
                massSlots[base + 1]!.set(s.dir[0], s.dir[1], s.dir[2], s.fury)
                massSlots[base + 2]!.set(invW2, 1 / (longR * longR) - invW2, sOut * sOut, sIn * sIn)
                massSlots[base + 3]!.set(s.off[0], s.off[1], s.off[2], 0)
            }
            const [t0, t1, t2] = [turn[0].value, turn[1].value, turn[2].value]
            for (let c = 0; c < CHUNKS; c += 1) {
                const ch = chunks[c]!
                const grow = ease(ch.onset, Math.min(1, ch.onset + ch.span), t)
                const base = c * CHUNK_STRIDE
                if (grow <= 0.02 || t >= 0.98) {
                    chunkSlots[base]!.set(0, 0, 0, 0)
                    chunkSlots[base + 1]!.set(0, 0, 0, 0)
                    continue
                }
                const headD = Math.min(0.935, blend(0.12, ch.reach, grow))
                const tailD = Math.max(0.04, headD - ch.trail * Math.min(1, grow * 1.4))
                const vx = ch.dir[0] * t0.x + ch.dir[1] * t1.x + ch.dir[2] * t2.x
                const vy = ch.dir[0] * t0.y + ch.dir[1] * t1.y + ch.dir[2] * t2.y
                const vz = ch.dir[0] * t0.z + ch.dir[1] * t1.z + ch.dir[2] * t2.z
                const hZ = vz * headD
                const tZ = vz * tailD
                if ((front && hZ < 0 && tZ < 0) || (!front && hZ >= 0 && tZ >= 0)) {
                    chunkSlots[base]!.set(0, 0, 0, 0)
                    chunkSlots[base + 1]!.set(0, 0, 0, 0)
                    continue
                }
                const hScale = eye / Math.max(eye - hZ, 0.25)
                const tScale = eye / Math.max(eye - tZ, 0.25)
                const projR = ch.radius * hScale * (1 - ease(0.75, 1.0, t) * 0.65)
                chunkSlots[base]!.set(vx * headD * hScale, vy * headD * hScale, vx * tailD * tScale, vy * tailD * tScale)
                chunkSlots[base + 1]!.set(projR, hZ, tZ, ch.warm)
            }
            return sh
        }
        sync()

        const live = (read: () => number): UF => uniform(0).onObjectUpdate(read) as UF
        const shell = live(sync)
        const eyeS = live(() => Math.max(EYE_RADII, 1.4 / Math.max(shellAt(age.value, star.value), 0.06)))
        const fadeIn = live(() => ease(0, 0.045, age.value))
        const earlyFlash = live(() => ease(0.0, 0.12, age.value) * (1 - ease(0.16, 0.42, age.value)))
        const shred = live(() => ease(0.42, 0.95, age.value))
        const fadeOut = live(() => ease(0.76, 1.0, age.value))
        const flung = live(() => Number(age.value < 0.98 && rolled().chunks.some(({ onset, span }) => ease(onset, Math.min(1, onset + span), age.value) > 0.02)))
        const cavity = live(() => blend(0.0, 0.14, ease(0.14, 0.44, age.value)))

        const atS = at.div(max(shell, 0.001)).toVar()
        const oV = vec3(0.0, 0.0, eyeS).toVar()
        const rawDir = vec3(atS, 0.0).sub(oV).toVar()
        const tMid = max(length(rawDir), 0.001).toVar()
        const dV = rawDir.div(tMid).toVar()
        const toNova = (v: NV3): NV3 => vec3(dot(v, turn[0]), dot(v, turn[1]), dot(v, turn[2]))
        const ro = toNova(oV).toVar()
        const rd = toNova(dV).toVar()

        const bSph = dot(ro, rd).toVar()
        const discSph = bSph.mul(bSph).sub(dot(ro, ro).sub(BOUND_RADIUS * BOUND_RADIUS)).toVar()
        const bestT = float(99.0).toVar()
        const bestPos = vec3(0.0).toVar()
        const bestM0 = vec4(0.0).toVar()
        const bestM1 = vec4(0.0, 0.0, 1.0, 0.0).toVar()
        const bestM2 = vec4(1.0, 0.0, 1.0, 1.0).toVar()
        const bestM3 = vec4(0.0).toVar()
        const grazeT = float(99.0).toVar()
        const grazeProx = float(0.0).toVar()

        If(discSph.greaterThan(0.0), () => {
            const sqSph = sqrt(max(discSph, 0.0)).toVar()
            const tEnter = max(bSph.negate().sub(sqSph), 0.0).toVar()
            const tExit = bSph.negate().add(sqSph).toVar()
            const tMin = (front ? tEnter : max(tEnter, tMid)).toVar()
            const tMax = (front ? min(tExit, tMid) : tExit).toVar()

            If(tMin.lessThan(tMax), () => {
                Loop({ start: int(0), end: int(MASSES), type: 'int', condition: '<' }, ({ i }) => {
                    const base = i.mul(int(MASS_STRIDE)).toVar()
                    const m0 = massData.element(base).toVar() as unknown as NV4
                    const m1 = massData.element(base.add(int(1))).toVar() as unknown as NV4
                    const m2 = massData.element(base.add(int(2))).toVar() as unknown as NV4
                    const m3 = massData.element(base.add(int(3))).toVar() as unknown as NV4
                    const oc = ro.sub(m0.xyz).toVar()
                    const rdU = dot(rd, m1.xyz).toVar()
                    const ocU = dot(oc, m1.xyz).toVar()
                    const qa = max(m2.x.add(m2.y.mul(rdU.mul(rdU))), 0.0001).toVar()
                    const qb = dot(oc, rd).mul(m2.x).add(m2.y.mul(ocU.mul(rdU))).toVar()
                    const qc = dot(oc, oc).mul(m2.x).add(m2.y.mul(ocU.mul(ocU))).toVar()
                    const discOut = qb.mul(qb).sub(qa.mul(qc.sub(m2.z))).toVar()

                    If(discOut.greaterThan(0.0), () => {
                        const sqOut = sqrt(max(discOut, 0.0)).toVar()
                        const tO0 = qb.negate().sub(sqOut).div(qa).toVar()
                        const tO1 = qb.negate().add(sqOut).div(qa).toVar()
                        If(tO1.greaterThan(tMin).and(tO0.lessThan(min(tMax, bestT))), () => {
                            const tPeak = qb.negate().div(qa).toVar()
                            const discIn = qb.mul(qb).sub(qa.mul(qc.sub(m2.w))).toVar()
                            const hitIn = discIn.greaterThan(0.0).toVar()
                            const tMid0 = hitIn.select(qb.negate().sub(sqrt(max(discIn, 0.0))).div(qa), tPeak).toVar()
                            const gPeak = float(-1.0).toVar()
                            If(discIn.lessThanEqual(0.0), () => { gPeak.assign(evalMassG(ro.add(rd.mul(tPeak)), m0, m1, m2, m3)) })
                            If(discIn.lessThanEqual(0.0).and(gPeak.greaterThan(0.0)).and(gPeak.lessThan(0.32)), () => {
                                If(tPeak.greaterThan(tMin).and(tPeak.lessThan(grazeT)), () => {
                                    grazeT.assign(tPeak)
                                    grazeProx.assign(smoothstep(0.0, 0.32, gPeak).oneMinus())
                                })
                            })
                            If(hitIn.or(gPeak.lessThanEqual(0.0)), () => {
                                If(tMid0.greaterThan(tMin).and(tO0.lessThan(min(tMax, bestT))), () => {
                                    const lo = tO0.toVar()
                                    const hi = tMid0.toVar()
                                    ;[0, 1, 2].forEach(() => {
                                        const mid = lo.add(hi).mul(0.5).toVar()
                                        const stepLo = evalMassG(ro.add(rd.mul(mid)), m0, m1, m2, m3).greaterThan(0.0)
                                        lo.assign(stepLo.select(mid, lo))
                                        hi.assign(stepLo.select(hi, mid))
                                    })
                                    const tHit = lo.add(hi).mul(0.5).toVar()
                                    const inHalf = front ? tHit.greaterThanEqual(tMin).and(tHit.lessThanEqual(tMax)) : tHit.greaterThan(tMin).and(tHit.lessThanEqual(tMax))
                                    If(inHalf.and(tHit.lessThan(bestT)), () => {
                                        const pHit = ro.add(rd.mul(tHit)).toVar()
                                        If(length(pHit).greaterThan(cavity), () => {
                                            bestT.assign(tHit); bestPos.assign(pHit)
                                            bestM0.assign(m0); bestM1.assign(m1); bestM2.assign(m2); bestM3.assign(m3)
                                        })
                                    })
                                })
                            })
                        })
                    })
                })
            })
        })

        const bestViewZ = bestT.lessThan(90.0).select(tMid.sub(bestT).mul(eyeS.div(tMid)), float(-99.0)).toVar()
        const chunkHit = float(0.0).toVar()
        const chunkHeat = float(0.0).toVar()
        const chunkWarm = float(0.0).toVar()
        If(flung.greaterThan(0.5), () => {
            Loop({ start: int(0), end: int(CHUNKS), type: 'int', condition: '<' }, ({ i }) => {
                const base = i.mul(int(CHUNK_STRIDE)).toVar()
                const a = chunkData.element(base).toVar() as unknown as NV4
                const b = chunkData.element(base.add(int(1))).toVar() as unknown as NV4
                If(b.x.greaterThan(0.0), () => {
                    const head = a.xy as NV2
                    const ab = a.zw.sub(head).toVar()
                    const ap = atS.sub(head).toVar()
                    const along = dot(ap, ab).div(max(dot(ab, ab), 0.0001)).clamp(0.0, 1.0).toVar()
                    const rad = b.x.mul(float(1.0).sub(along.mul(0.84))).toVar()
                    const d = length(ap.sub(ab.mul(along))).toVar()
                    If(d.lessThan(rad), () => {
                        const cz = b.y.add(b.z.sub(b.y).mul(along)).toVar()
                        const inHalf = front ? cz.greaterThanEqual(0.0) : cz.lessThan(0.0)
                        If(inHalf.and(cz.greaterThan(bestViewZ)), () => {
                            bestViewZ.assign(cz)
                            chunkHit.assign(1.0)
                            const core = float(1.0).sub(d.div(max(rad, 0.0001)))
                            chunkHeat.assign(float(1.0).sub(along.mul(0.85)).mul(0.75).add(core.mul(0.35)).sub(front ? 0.0 : 0.14))
                            chunkWarm.assign(b.w)
                        })
                    })
                })
            })
        })

        const outColor = vec4(0.0).toVar()
        const outDeep = float(front ? 0.0 : -1.0).toVar()
        If(chunkHit.greaterThan(0.5).or(bestT.lessThan(90.0)), () => {
            const massVP = oV.add(dV.mul(bestT)).mul(shell)
            const chunkVP = vec3(at.mul(eyeS.sub(bestViewZ).div(max(eyeS, 0.001))), bestViewZ.mul(shell))
            const viewPoint = chunkHit.greaterThan(0.5).select(chunkVP, massVP).toVar()
            outDeep.assign(viewPoint.z)
            const impact = meet(viewPoint).toVar()
            const finalHeat = float(-9.0).toVar()
            const isWarm = float(0.0).toVar()

            If(chunkHit.greaterThan(0.5), () => {
                finalHeat.assign(chunkHeat.add(impact.y.mul(0.5)).sub(impact.x.sub(0.45).max(0.0).mul(4.0)).sub(fadeOut.mul(1.1)).clamp(-2.0, 1.0))
                isWarm.assign(chunkWarm.add(impact.y.mul(0.4)).add(rank.mul(0.35)).greaterThan(0.65).select(float(1.0), float(0.0)))
            })
            If(chunkHit.lessThan(0.5), () => {
                const eps = 0.015
                const g0 = evalMassG(bestPos, bestM0, bestM1, bestM2, bestM3).toVar()
                const gx = evalMassG(bestPos.add(vec3(eps, 0.0, 0.0)), bestM0, bestM1, bestM2, bestM3)
                const gy = evalMassG(bestPos.add(vec3(0.0, eps, 0.0)), bestM0, bestM1, bestM2, bestM3)
                const gz = evalMassG(bestPos.add(vec3(0.0, 0.0, eps)), bestM0, bestM1, bestM2, bestM3)
                const surfN = normalize(vec3(gx.sub(g0), gy.sub(g0), gz.sub(g0)).add(vec3(0.00001, 0.0, 0.0))).toVar()
                const radDist = max(length(bestPos), 0.001).toVar()
                const pNorm = bestPos.div(radDist).toVar()
                const geoDome = evalBillow(bestPos, bestM3.xyz).toVar()

                const nMacro = (solidNoise(bestPos.mul(2.4).sub(pNorm.mul(age.mul(1.1))) as NV3, uint(salt)) as NF).toVar()
                const nFine = (solidNoise(bestPos.mul(6.2).add(vec3(nMacro.mul(1.4), nMacro.mul(-1.2), age.mul(1.5))) as NV3, uint(salt).add(uint(0x10001))) as NF).toVar()
                const invN1 = float(1.0).sub(nMacro).toVar()
                const invN2 = float(1.0).sub(nFine).toVar()

                const dome = geoDome.mul(0.42).add(float(1.0).sub(invN1.mul(invN1)).mul(0.36)).add(float(1.0).sub(invN2.mul(invN2)).mul(0.22)).clamp(0.0, 1.0).toVar()
                const invDome = float(1.0).sub(dome).toVar()
                const crease = invDome.mul(invDome).toVar()
                const viewDot = abs(dot(surfN, rd)).clamp(0.0, 1.0).toVar()
                const coreLit = dot(surfN, pNorm.negate()).mul(0.5).add(0.5).clamp(0.0, 1.0).toVar()
                const nearCore = smoothstep(0.14, 0.86, radDist).oneMinus().toVar()
                const contactShadow = float(0.0).toVar()
                If(grazeT.lessThan(bestT), () => { contactShadow.assign(grazeProx.mul(smoothstep(0.04, 0.68, bestT.sub(grazeT)).oneMinus())) })
                const depthCue = viewPoint.z.div(max(shell, 0.05)).mul(0.13).sub(front ? 0.0 : 0.16)

                const hotRegion = smoothstep(0.24, 0.78, nMacro).toVar()
                const domeCool = float(1.0).sub(dome.mul(0.58)).toVar()
                const solidHeat = float(0.05)
                    .add(crease.mul(hotRegion.mul(0.55).add(0.95)))
                    .add(bestM1.w.mul(domeCool))
                    .add(coreLit.mul(domeCool).mul(0.28))
                    .add(nearCore.mul(domeCool).mul(0.28))
                    .add(hotRegion.mul(invDome).mul(0.32))
                    .add(earlyFlash.mul(0.65))
                    .add(impact.y.mul(0.66))
                    .sub(contactShadow.mul(0.42))
                    .add(depthCue)
                    .clamp(0.06, 1.0).toVar()

                const edgeRip = smoothstep(0.0, 0.3, viewDot).oneMinus().mul(float(0.6).sub(nMacro.mul(0.55).add(nFine.mul(0.45))).max(0.0)).mul(1.7)
                const filamentKeep = max(crease.mul(0.95).add(hotRegion.mul(0.25)), nFine.mul(0.48)).add(impact.y.mul(0.35))
                const tear = shred.mul(float(1.0).sub(filamentKeep).max(0.0)).mul(1.55).add(fadeOut.mul(1.15))
                const leeCut = impact.x.add(nMacro.sub(0.5).mul(0.44)).add(nFine.sub(0.5).mul(0.26)).sub(0.5).max(0.0).mul(3.6)
                finalHeat.assign(solidHeat.sub(tear).sub(edgeRip).sub(leeCut).sub(fadeIn.oneMinus().mul(1.15)))

                const streak = smoothstep(0.22, 0.78, nMacro.mul(0.65).add(nFine.mul(0.35)))
                const warmField = nearCore.mul(0.55).add(streak.mul(float(1.0).sub(dome.mul(0.6))).mul(0.58)).add(coreLit.mul(0.2)).add(impact.y.mul(0.38)).add(rank.mul(0.48))
                isWarm.assign(warmField.greaterThan(0.76).select(float(1.0), float(0.0)))
            })

            const warmFlag = isWarm.greaterThan(0.5).toVar()
            outColor.assign(stepped(finalHeat, rank, COOL.map((slot, idx) => warmFlag.select(donor[WARM[idx]!]!, colors[slot]!)), 0.55))
        })

        return { color: outColor, deep: outDeep }
    },
} satisfies NovaLook
