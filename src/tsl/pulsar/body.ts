import { Mesh, MeshBasicNodeMaterial, NoBlending, PlaneGeometry, Vector3, Vector4, type Node, type Texture } from 'three/webgpu'
import {
    Break, Discard, Fn, If, Loop, abs, clamp, depth, dot, float, floor, int, ivec2, max, min, mix, positionGeometry, screenCoordinate, select,
    sqrt, texture, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { deriveSeed } from '../../rng'
import type { NF, NV2, NV3, NV4, UV4 } from '../common'
import { createDiscMesh } from '../discMesh'
import { ditherRank } from '../lighting'
import { createDitherMode } from '../lightRig'
import { MOST_SAMPLES, type Exposure } from './motion'
import { PERIOD, loopNoise, swing } from './noise'
import { EYE, STYLE_IDS, beamLengthOf, tubeOf, type PulsarKnobs } from './spec'

export { EYE }

// Per pose, and the budget shared by all of an exposure's poses
const BEAM_STEPS = 6
const BEAM_BUDGET = 12
// One pose per stratum of the exposure
const BEAM_POSES = 4
const FOG_STEPS = 8
const TRACE_STEPS = 12
// Share of a step that dithers
const HATCH = 0.7

/* Draw order where two things share a pixel, 0–1; the strokes use the same scale */
export const RANK = {
    halo: 0.1, fieldDeep: 0.2, beamDeep: 0.3, star: 0.4, fieldMiddle: 0.5, beamMiddle: 0.6, field: 0.7, beam: 0.8, spark: 0.9, core: 0.95,
} as const

const poseVectors = (x: number, y: number, z: number) => {
    const values = Array.from({ length: MOST_SAMPLES + 1 }, () => new Vector3(x, y, z))
    const node = uniformArray(values, 'vec3')
    const at = (index: Node<'int'>): NV3 => node.element(index) as unknown as NV3
    return { values, at, between: (index: Node<'int'>, share: NF): NV3 => mix(at(index), at(index.add(1)), share).normalize() }
}

export const createPulsarUniforms = () => ({
    pixels: uniform(100.0),
    // Art px per target texel; above 1 where the live view caps its size
    texelArt: uniform(1.0),
    ditherCropOffset: uniform(0.0),
    beamsBaked: uniform(0.0),
    ditherMode: createDitherMode(),
    salt: uniform(1, 'uint'),
    style: uniform(0.0),
    frame: uniform(2.0),
    samples: uniform(1, 'int'),
    bodyScale: uniform(2.0),
    // Each beam's quad: middle line start→end, and half its width
    beamQuads: [0, 1].map(() => ({ line: uniform(new Vector4()), half: uniform(0.0) })),
    beamSteps: uniform(BEAM_STEPS, 'int'),
    beamPoses: uniform(1, 'int'),
    magneticX: poseVectors(1, 0, 0),
    magneticY: poseVectors(0, 1, 0),
    magneticZ: poseVectors(0, 0, 1),
    starX: poseVectors(1, 0, 0),
    starY: uniform(new Vector3(0, 1, 0)),
    starZ: poseVectors(0, 0, 1),
    // cos and sin of two opposite turns
    churn: uniform(new Vector4(1, 0, 1, 0)),
    // Noise cells, within one period
    flow: uniform(0.0),
    pulse: uniform(0.0),
    flare: uniform(0.0),
    star: uniform(0.12),
    beamLength: uniform(0.8),
    beamFoot: uniform(0.03),
    beamSpread: uniform(0.12),
    grain: uniform(0.5),
    field: uniform(0.6),

    ring: uniform(0.28),
    tube: uniform(0.22),
    colors: Array.from({ length: 11 }, () => uniform(new Vector4(1, 1, 1, 1))),
})
export type PulsarUniforms = ReturnType<typeof createPulsarUniforms>

const turnOf = (turns: number): [number, number] => {
    const angle = (turns - Math.floor(turns)) * 2 * Math.PI
    return [Math.cos(angle), Math.sin(angle)]
}

export const writePulsar = (u: PulsarUniforms, spec: PulsarKnobs, seed: number, exposure: Exposure, phase: number): void => {
    u.salt.value = deriveSeed(seed, 31)
    u.style.value = STYLE_IDS.indexOf(spec.style)
    u.samples.value = exposure.samples
    u.beamPoses.value = Math.min(exposure.samples, BEAM_POSES)
    u.beamSteps.value = exposure.samples > 1 ? Math.max(2, Math.ceil(BEAM_BUDGET / u.beamPoses.value)) : BEAM_STEPS
    exposure.poses.forEach(({ magnetic, star }, i) => {
        u.magneticX.values[i]!.set(...magnetic[0])
        u.magneticY.values[i]!.set(...magnetic[1])
        u.magneticZ.values[i]!.set(...magnetic[2])
        u.starX.values[i]!.set(...star[0])
        u.starZ.values[i]!.set(...star[2])
    })
    u.starY.value.set(...exposure.poses[0]!.star[1])
    u.churn.value.set(...turnOf(-3 * phase), ...turnOf(2 * phase))
    u.flow.value = phase % 1 * PERIOD
    u.pulse.value = exposure.pulse * spec.pulse
    u.flare.value = exposure.flare
    u.star.value = spec.star
    u.beamLength.value = beamLengthOf(spec)
    u.beamSpread.value = Math.tan(spec.beamWidth * Math.PI / 360)
    u.beamFoot.value = spec.star * 0.22 + spec.beamWidth * 0.0006
    u.grain.value = spec.grain
    u.field.value = spec.field

    for (const [i, sign] of [[0, 1], [1, -1]] as const) quadOf(u.beamQuads[i]!, exposure, sign, u.beamLength.value, u.beamFoot.value + u.beamSpread.value * u.beamLength.value)
    const { ring, tube } = tubeOf(spec)
    u.ring.value = ring
    u.tube.value = tube
}

/* Along the beam for one pose; a box around every pose's beam otherwise */
const quadOf = (quad: PulsarUniforms['beamQuads'][number], exposure: Exposure, sign: number, length: number, widest: number): void => {
    let [half, lowX, lowY, highX, highY] = [0, 0, 0, 0, 0]
    const tips = exposure.poses.map(({ magnetic: [, [x, y, z]] }) => {
        const near = 1 - Math.max(0, sign * z * length) / EYE
        half = Math.max(half, widest / near + 0.03)
        return [sign * x * length / (1 - sign * z * length / EYE), sign * y * length / (1 - sign * z * length / EYE)] as const
    })
    for (const [x, y] of tips) [lowX, lowY, highX, highY] = [Math.min(lowX, x), Math.min(lowY, y), Math.max(highX, x), Math.max(highY, y)]
    if (exposure.samples === 1) {
        const [x, y] = tips[0]!
        const size = Math.hypot(x, y)
        const [dx, dy] = size > 0.000001 ? [x / size, y / size] : [1, 0]
        quad.line.value.set(-dx * half, -dy * half, x + dx * half, y + dy * half)
    } else {
        const middle = (lowY + highY) / 2
        quad.line.value.set(lowX - half, middle, highX + half, middle)
        half += (highY - lowY) / 2
    }
    quad.half.value = half
}

const square = (value: NF): NF => value.mul(value)

const along = (spot: NV2, z: NF): NV3 => vec3(spot.mul(float(1.0).sub(z.div(EYE))), z)

const beamLight = (u: PulsarUniforms, spot: NV2, axis: NV3, front: NF): { light: NF, middle: NV3 } => {
    const light = float(0.0).toVar()
    const middle = vec3(0.0).toVar()
    const a = vec3(spot, 0.0)
    const b = vec3(spot.mul(-1 / EYE), 1.0).toVar()
    const sa = dot(a, axis).toVar()
    const steep = dot(b, axis).toVar()
    const sb = select(steep.lessThan(0.0), min(steep, -0.0001), max(steep, 0.0001)).toVar()
    const k = u.beamSpread
    const foot = u.star.mul(0.9)
    const wide = u.beamFoot.add(k.mul(sa.sub(foot))).toVar()
    const atFoot = foot.sub(sa).div(sb).toVar()
    const atTip = u.beamLength.sub(sa).div(sb).toVar()
    const lo = max(min(atFoot, atTip), front).toVar()
    const hi = max(atFoot, atTip).toVar()
    // Inside the cone where A z² + 2 B z + C < 0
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
    If(hi.greaterThan(lo), () => {
        const step = hi.sub(lo).div(float(u.beamSteps)).toVar()
        const sum = vec4(0.0).toVar()
        Loop({ start: int(0), end: u.beamSteps, type: 'int', condition: '<' }, ({ i }) => {
            const q = along(spot, lo.add(step.mul(float(i).add(0.5)))).toVar()
            const s = dot(q, axis).toVar()
            const w = u.beamFoot.add(k.mul(s.sub(foot))).max(0.001).toVar()
            const inside = max(float(1.0).sub(dot(q, q).sub(s.mul(s)).div(w.mul(w))), 0.0)
            const left = clamp(float(1.0).sub(s.sub(foot).div(u.beamLength.sub(foot))), 0.0, 1.0).toVar()
            const glow = inside.mul(left.mul(1.7).min(1.0)).mul(left.mul(0.45).add(0.55)).div(w).toVar()
            sum.addAssign(vec4(q.mul(glow), glow))
        })
        light.assign(sum.w.mul(step))
        middle.assign(sum.xyz.div(max(sum.w, 0.00001)))
    })
    return { light, middle }
}

interface Axes { x: NV3, y: NV3, z: NV3 }
type NI = Node<'int'>

const beamGrain = (u: PulsarUniforms, at: NV3, axes: Axes, axis: NV3, side: number): NF => {
    const s = dot(at, axis).toVar()
    const w = u.beamFoot.add(u.beamSpread.mul(s.sub(u.star.mul(0.9)))).max(0.01).toVar()
    const across = vec2(dot(at, axes.x), dot(at, axes.z)).div(w).toVar()
    const knots = swing(vec3(across.mul(0.7).add(side * 9), s.mul(11.0).sub(u.flow.mul(6.0))), u.salt)
    const threads = swing(vec3(across.mul(2.6).add(side * 5), s.mul(4.0).sub(u.flow.mul(3.0))), u.salt)
    return knots.mul(0.75).add(threads.mul(0.55))
}

const toMagnetic = (axes: Axes, q: NV3): NV3 => vec3(dot(q, axes.x), dot(q, axes.y), dot(q, axes.z))

const tubeDistance = (u: PulsarUniforms, q: NV3): NF => {
    const out = sqrt(q.x.mul(q.x).add(q.z.mul(q.z))).sub(u.ring).toVar()
    return sqrt(out.mul(out).add(q.y.mul(q.y))).sub(u.tube)
}

const currentOf = (u: PulsarUniforms, n: NV3): NF => {
    const drift = swing(n.mul(0.8).add(vec3(21.0, 5.0, u.flow.mul(2.0))), u.salt)
    return clamp(drift.add(u.field.mul(0.6)).sub(0.2).mul(2.5), 0.0, 1.0)
}

/* After Mommyship's galaxy-map pulsar; the far side skips the fine veins */
const plasmaSkin = (u: PulsarUniforms, at: NV3, near: boolean): NF => {
    const round = sqrt(at.x.mul(at.x).add(at.z.mul(at.z))).max(0.0001).toVar()
    const heading = at.xz.div(round).toVar()
    const inner = u.ring.sub(round).div(u.tube).toVar()
    // Read on an even torus, so the pattern never bunches up at the poles
    const n = vec3(heading.mul(float(3.0).sub(inner)), at.y.div(u.tube)).mul(0.62).toVar()
    const { flow, salt } = u
    const ridge = (noise: NF): NF => square(square(float(1.0).sub(abs(noise))))
    const wide = ridge(swing(n.mul(1.5).add(vec3(3.7, 8.1, flow.negate())), salt)).mul(1.15)
    const bolts = near ? wide.add(ridge(swing(n.mul(2.9).add(vec3(11.3, 2.9, flow.mul(2.0))), salt)).mul(0.75)) : wide.mul(1.35)
    const fade = clamp(inner.add(0.75).div(1.3), 0.0, 1.0)
    const gate = swing(vec3(heading.mul(2.4), flow.add(at.y.div(u.tube))), salt).toVar()
    const pole = clamp(inner.add(gate.mul(0.4)).add(0.15).div(0.6), 0.0, 1.0)
    return square(bolts.mul(0.75)).mul(max(fade, clamp(gate.mul(1.2).add(0.55), 0.0, 0.9))).mul(currentOf(u, n))
        .add(square(square(pole)).mul(u.pulse.mul(0.15).add(0.25)))
}

const steps = (value: NF, rank: NF): NF => floor(value.add(rank.sub(0.5).mul(HATCH)))

const pixelAt = (u: PulsarUniforms, world: NV2) => {
    const across = u.pixels.mul(u.frame).toVar()
    const texel = floor(vec2(world.x, world.y.negate()).add(u.frame.mul(0.5)).mul(u.pixels)).add(0.5).toVar()
    const raw = texel.div(across).toVar()
    const spot = vec2(texel.x.sub(across.mul(0.5)), across.mul(0.5).sub(texel.y)).div(u.pixels).toVar()
    const away = sqrt(dot(spot, spot)).toVar()
    // Ranked on the target's grid, so a capped live view dithers every texel
    const rank = ditherRank(raw, across.div(u.texelArt), u.ditherMode, u.ditherCropOffset).toVar()
    const spread = rank.mul(0.999).mul(float(u.samples)).toVar()
    const pick = int(floor(spread)).toVar()
    const share = spread.sub(floor(spread)).toVar()
    const axes = { x: u.magneticX.between(pick, share).toVar(), y: u.magneticY.between(pick, share).toVar(), z: u.magneticZ.between(pick, share).toVar() }
    const color = vec4(0.0).toVar()
    const place = float(0.0).toVar()
    const put = (level: NF, least: number, paint: UV4, at: number): void => {
        If(level.greaterThanEqual(least).and(place.lessThan(at)), () => {
            color.assign(paint)
            place.assign(at)
        })
    }

    const onStar = away.lessThan(u.star).toVar()
    const front = select(onStar, sqrt(max(u.star.mul(u.star).sub(away.mul(away)), 0.0)), float(-EYE)).toVar()
    return { raw, across, spot, away, rank, pick, share, axes, color, place, put, onStar, front }
}

export const createPulsarLayer = (u: PulsarUniforms): Mesh => {
    const material = new MeshBasicNodeMaterial({ transparent: true })
    const [core, star, shade, halo, beam, beamMiddle, , field, fieldMiddle, fieldDeep] = u.colors
    material.fragmentNode = Fn(() => {
        const world = positionGeometry.xy.mul(u.bodyScale).toVar()
        const { spot, away, rank, pick, share, axes, color, place, put, onStar, front } = pixelAt(u, world)

        const reach = float(0.7).add(u.pulse.mul(1.5))
        const glow = float(1.0).sub(away.div(u.star).sub(1.0).div(reach)).toVar()
        If(glow.greaterThan(-0.2), () => {
            const level = steps(glow.mul(u.pulse.mul(0.8).add(2.6)).add(0.2), rank).toVar()
            put(level, 1, halo, RANK.halo)
            put(level, 2, shade, RANK.fieldDeep + 0.01)
            put(level, 3, star, RANK.beamDeep + 0.01)
        })

        If(onStar, () => {
            const n = vec3(spot, front).div(u.star).toVar()
            const s = vec3(dot(n, u.starX.between(pick, share)), dot(n, u.starY), dot(n, u.starZ.between(pick, share))).toVar()
            const spun = (c: NF, d: NF): NV3 => vec3(s.x.mul(c).sub(s.z.mul(d)), s.x.mul(d).add(s.z.mul(c)), s.y)
            const coarse = swing(spun(u.churn.x, u.churn.y).mul(2.4).add(vec3(4.0, 7.0, 8.0)), u.salt)
            const fine = swing(spun(u.churn.z, u.churn.w).mul(4.1).add(vec3(14.0, 9.0, 8.0)), u.salt)
            const cap = max(abs(dot(n, axes.y)).sub(0.72).mul(4.5), 0.0)
            const heat = float(1.35).add(coarse.mul(0.75)).add(fine.mul(0.5)).add(cap.mul(1.6)).add(u.pulse.mul(1.3))
                .sub(square(away.div(u.star)).mul(0.6))
            const level = steps(heat, rank).toVar()
            color.assign(shade!)
            If(level.greaterThanEqual(1.0), () => { color.assign(star!) })
            If(level.greaterThanEqual(2.0), () => { color.assign(core!) })
            place.assign(RANK.star)
        })

        const outer = u.ring.add(u.tube).toVar()
        If(away.lessThan(outer.mul(1.08)).and(u.field.greaterThan(0.0)), () => {
            const b = vec3(spot.mul(-1 / EYE), 1.0).toVar()
            const from = toMagnetic(axes, vec3(spot, 0.0)).toVar()
            const way = toMagnetic(axes, b).toVar()
            // Ball just past the field; perspective widens its rim past `outer`
            const lean = away.mul(away).div(EYE).toVar()
            const squared = away.mul(away).div(EYE * EYE).add(1.0).toVar()
            const cross = sqrt(max(lean.mul(lean).sub(squared.mul(away.mul(away).sub(outer.mul(outer).mul(1.02)))), 0.0))
            const nearest = lean.add(cross).div(squared).toVar()
            const farthest = lean.sub(cross).div(squared).toVar()
            If(u.style.lessThan(0.5), () => {
                const at = (z: NF): NV3 => from.add(way.mul(z))
                // The torus lies between planes at ±tube
                const tilt = select(abs(way.y).lessThan(0.0001), float(0.0001), way.y).toVar()
                const top = u.tube.sub(from.y).div(tilt).toVar()
                const bottom = u.tube.negate().sub(from.y).div(tilt).toVar()
                const near = min(nearest, max(top, bottom)).toVar()
                const far = max(max(farthest, min(top, bottom)), front).toVar()
                const close = 0.006
                // Short steps: a line of sight is longer than its height
                const walk = (spot: typeof near, way: number): void => {
                    Loop(TRACE_STEPS, () => {
                        const gap = tubeDistance(u, at(spot)).toVar()
                        If(gap.lessThan(0.0005), () => { Break() })
                        spot.addAssign(gap.mul(way))
                    })
                }
                walk(near, -0.96)
                // Arcs lasting a sliver of the exposure dim with it
                const gain = u.field.mul(2.0).add(2.6).mul(u.pulse.mul(0.3).add(1.0)).div(sqrt(float(u.samples))).toVar()
                const level = float(0.0).toVar()
                If(tubeDistance(u, at(near)).lessThan(close).and(near.greaterThan(front)), () => {
                    level.assign(steps(plasmaSkin(u, at(near), true).mul(gain).mul(1.9), rank))
                    If(onStar.not().and(level.lessThan(1.0)).and(rank.lessThan(0.5)), () => {
                        walk(far, 0.96)
                        If(far.lessThan(near), () => {
                            level.assign(min(steps(plasmaSkin(u, at(far), false).mul(gain).mul(1.2), rank), 2.0))
                        })
                    })
                })
                put(level, 1, fieldDeep, RANK.fieldDeep)
                put(level, 2, fieldMiddle, RANK.fieldMiddle)
                put(level, 3, field, RANK.field)
                put(level, 5, core, RANK.spark)
            }).Else(() => {
                const stride = nearest.sub(farthest).div(FOG_STEPS).toVar()
                const sum = vec2(0.0).toVar()
                Loop(FOG_STEPS, ({ i }) => {
                    const z = nearest.sub(stride.mul(float(i).add(0.5))).toVar()
                    const inside = max(tubeDistance(u, from.add(way.mul(z))).div(u.tube).negate(), 0.0).toVar()
                    const thick = square(inside).mul(select(z.lessThan(front), 0.0, 1.0)).toVar()
                    sum.addAssign(vec2(z.mul(thick), thick))
                })
                If(sum.y.greaterThan(0.0), () => {
                    const at = from.add(way.mul(sum.x.div(sum.y))).toVar()
                    const cloud = loopNoise(vec3(at.xz.mul(6.0), at.y.mul(6.0).add(u.flow)), u.salt)
                    const glowing = clamp(swing(at.div(u.ring.add(u.tube)).mul(2.6).add(vec3(7.0, 3.0, u.flow.mul(2.0))), u.salt).mul(2.5).sub(0.5), 0.0, 1.0)
                    const fog = sum.y.mul(stride).div(u.tube).mul(u.field).mul(cloud.mul(2.6).add(0.4)).mul(glowing)
                    const level = min(steps(fog.mul(u.pulse.mul(0.3).add(1.0)), rank), 2.0).toVar()
                    put(level, 1, fieldDeep, RANK.fieldDeep)
                    put(level, 2, fieldMiddle, RANK.fieldDeep + 0.02)
                })
            })
        })

        const glint = u.flare.mul(u.pulse.mul(0.6).add(0.4))
        const shine = float(1.0).sub(max(abs(spot.x), abs(spot.y)).div(glint.mul(0.75).max(0.001))).toVar()
        // Thin where both arms meet, so the middle stays a point and never a box
        const arm = max(abs(spot.x), abs(spot.y))
        const width = min(shine.mul(shine).mul(0.022), arm.mul(0.3)).max(u.texelArt.div(u.pixels))
        If(shine.greaterThan(0.0).and(min(abs(spot.x), abs(spot.y)).lessThan(width)), () => {
            const level = steps(shine.mul(3.2), rank).toVar()
            put(level, 1, beamMiddle, RANK.beamMiddle)
            put(level, 2, beam, RANK.beam)
            put(level, 3, core, RANK.core)
        })

        If(place.lessThan(0.05), () => { Discard() })
        depth.assign(float(1.0).sub(place)).toStack()
        return vec4(color.xyz, 1.0)
    })()
    const mesh = createDiscMesh(material)
    return mesh
}

/* `bakedLight` is the whole-turn light the bake mesh writes: middle in xyz, strength in w */
export const createBeamLayer = (u: PulsarUniforms, sign: 1 | -1, bakedLight: Texture): { live: Mesh, bake: Mesh } => {
    const { line, half } = u.beamQuads[sign > 0 ? 0 : 1]!
    const placed = Fn(() => {
        const at = positionGeometry.xy.toVar()
        const way = line.zw.sub(line.xy).toVar()
        const across = vec2(way.y.negate(), way.x).div(max(sqrt(dot(way, way)), 0.000001))
        return line.xy.add(way.mul(at.x.add(0.5))).add(across.mul(at.y.mul(2.0).mul(half)))
    })()
    const world = varying(placed) as unknown as NV2
    const [core, , , , beam, beamMiddle, beamDeep] = u.colors
    const side = sign > 0 ? 1 : 2

    const lightOf = (spot: NV2, rank: NF, front: NF): NV4 => {
        const total = float(0.0).toVar()
        const most = float(0.0).toVar()
        const picked = vec4(0.0).toVar()
        // Named, because the beam's inner loop uses `i`
        Loop({ start: int(0), end: u.beamPoses, type: 'int', condition: '<', name: 'stratum' } as unknown as { start: NI, end: NI }, (inputs) => {
            const stratum = (inputs as unknown as { stratum: NI }).stratum
            // Rank picks the place in each stratum, so a full turn dithers into one cone
            const at = float(stratum).add(rank.mul(0.999)).mul(float(u.samples)).div(float(u.beamPoses)).toVar()
            const axis = u.magneticY.between(int(floor(at)), at.sub(floor(at))).mul(sign).toVar()
            const tipZ = axis.z.mul(u.beamLength).toVar()
            const tip = axis.xy.mul(u.beamLength).div(float(1.0).sub(tipZ.div(EYE))).toVar()
            const onAxis = clamp(dot(spot, tip).div(max(dot(tip, tip), 0.000001)), 0.0, 1.0)
            const off = spot.sub(tip.mul(onAxis)).toVar()
            const widest = u.beamFoot.add(u.beamSpread.mul(u.beamLength)).div(float(1.0).sub(max(tipZ, 0.0).div(EYE))).add(0.03)
            If(dot(off, off).lessThan(widest.mul(widest)), () => {
                const { light, middle } = beamLight(u, spot, axis, front)
                const nearness = middle.z.mul(0.45).add(0.9).add(select(middle.z.greaterThan(0.0), u.flare.mul(1.6), 0.0))
                const bright = light.mul(nearness).toVar()
                total.addAssign(bright)
                most.assign(max(most, bright))
                If(picked.w.lessThanEqual(0.0), () => { picked.assign(vec4(middle, light)) })
            })
        })
        // Tone curve: a smear shows, dimmer than a beam at rest
        return vec4(picked.xyz, sqrt(total.div(float(u.beamPoses)).mul(most)))
    }

    const make = (shade: (material: MeshBasicNodeMaterial) => void): Mesh => {
        const material = new MeshBasicNodeMaterial({ transparent: true })
        material.positionNode = vec3(placed, 0.0)
        shade(material)
        const mesh = new Mesh(new PlaneGeometry(1, 1), material)
        mesh.frustumCulled = false
        return mesh
    }

    const live = make((material) => {
        material.fragmentNode = Fn(() => {
            const light = vec4(0.0).toVar()
            const shown = vec4(0.0).toVar()
            const place = float(0.0).toVar()
            const baked = u.beamsBaked.greaterThan(0.5).toVar()
            If(baked, () => { light.assign(texture(bakedLight).load(ivec2(floor(screenCoordinate)))) })
            // A whole turn's quad spans most of the frame; the baked light decides which pixels go on
            If(baked.not().or(light.w.greaterThan(0.0)), () => {
                const at = pixelAt(u, world)
                const { rank, axes, put } = at
                If(baked.not(), () => { light.assign(lightOf(at.spot, rank, at.front)) })
                const mean = light.w
                If(mean.greaterThan(0.0), () => {
                    const grainy = u.grain.mul(1.9).mul(beamGrain(u, light.xyz, axes, axes.y.mul(sign), side)).add(1.0).max(0.4)
                    // Capped before the grain, so a beam seen end-on keeps its texture
                    const bright = min(mean.mul(u.pulse.mul(0.8).add(3.2)), 4.4)
                    const level = min(steps(bright.mul(grainy).add(0.15), rank), 4.0).toVar()
                    put(level, 1, beamDeep, RANK.beamDeep)
                    put(level, 2, beamMiddle, RANK.beamMiddle)
                    put(level, 3, beam, RANK.beam)
                    put(level, 4, core, RANK.core)
                })
                shown.assign(at.color)
                place.assign(at.place)
            })
            If(place.lessThan(0.05), () => { Discard() })
            depth.assign(float(1.0).sub(place)).toStack()
            return vec4(shown.xyz, 1.0)
        })()
    })
    const bake = make((material) => {
        material.blending = NoBlending
        material.transparent = false
        material.depthTest = false
        material.depthWrite = false
        material.fragmentNode = Fn(() => {
            const { spot, rank, front } = pixelAt(u, world)
            return lightOf(spot, rank, front)
        })()
    })
    bake.visible = false
    return { live, bake }
}
