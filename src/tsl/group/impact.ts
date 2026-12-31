import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector2, Vector3 } from 'three/webgpu'
import { Discard, Fn, If, abs, dot, exp, float, floor, length, max, min, mix, positionGeometry, sin, smoothstep, sqrt, uint, uniform, varying, vec2, vec3, vec4 } from 'three/tsl'
import type { NF, NV2, NV3, UF, UV3, UV4 } from '../common'
import { ditherRank } from '../lighting'
import { createDitherMode } from '../lightRig'
import { solidNoise } from '../star/noise'
import { HEAT, stepped } from './paint'

/* What the stars around a nova do to a point of its gas; `bodies` as in novaView.ts, `at` in shares of `reach`.
   x: 1 in a star's lee, where no gas gets. y: 1 where the gas piles up against one. */
export const meeting = (bodies: readonly UV4[]) => (at: NV3): NV2 => {
    const out = vec2(0.0).toVar()
    for (const { xyz, w } of bodies) If(w.greaterThan(0.0), () => {
        const away = length(xyz).toVar()
        const along = dot(at, xyz).div(away).toVar()
        const aside = sqrt(max(dot(at, at).sub(along.mul(along)), 0.0))
        // Star radii past its middle
        const past = along.sub(away).div(w).toVar()
        const cone = w.mul(along).div(sqrt(max(away.mul(away).sub(w.mul(w)), 1e-4))).mul(smoothstep(1.0, 4.0, past).mul(-0.3).add(1.0))
        const lee = smoothstep(0.0, 0.3, cone.sub(aside).div(w)).mul(smoothstep(-0.7, 0.1, past))
        const pressed = smoothstep(0.0, 0.5, length(at.sub(xyz)).div(w).sub(1.0)).oneMinus().mul(smoothstep(-0.7, 0.1, past).oneMinus())
        out.assign(max(out, vec2(lee, pressed)))
    })
    return out
}

/* Lengths in radii of the star that is hit */
interface ImpactUniforms {
    // Its distance from the nova
    readonly away: UF
    // How far the blast has come
    readonly wave: UF
    // From its middle to its point
    readonly tall: UF
    // 0–1, from the moment it hits
    readonly power: UF
    readonly salt: UF
}
export const createImpactUniforms = () => ({ away: uniform(2), wave: uniform(0), tall: uniform(1), power: uniform(0), salt: uniform(1) }) satisfies ImpactUniforms

/* The surface's share: a white-hot front that spreads from the near side, and the glow it leaves. `from`: unit direction to the nova, in the star's frame. */
export const struck = (at: NV3, rank: NF, from: UV3, { away, wave, tall, power, salt }: ImpactUniforms): { readonly heat: NF, readonly tint: NF } => {
    const heat = float(0.0).toVar()
    const tint = float(0.0).toVar()
    const facing = dot(at, from).toVar()
    const come = wave.sub(sqrt(max(away.mul(away).add(tall.mul(tall)).sub(away.mul(tall).mul(facing).mul(2.0)), 0.0))).toVar()
    If(power.greaterThan(0.0).and(come.greaterThan(-0.2)).and(facing.greaterThan(-0.4)), () => {
        const torn = abs((solidNoise(at.mul(5.5) as NV3, uint(salt)) as NF).mul(2.0).sub(1.0)).toVar()
        const since = come.add(torn.sub(0.35).mul(0.22)).toVar()
        const front = exp(max(since, 0.0).mul(-11.0))
        const glow = exp(max(since, 0.0).mul(-1.1)).mul(torn.mul(0.6).add(0.3))
        // Past the horizon the gas only creeps
        const seen = smoothstep(-0.4, 0.45, facing)
        heat.assign(smoothstep(0.0, 0.05, since).mul(front.add(glow)).mul(seen).mul(power))
        tint.assign(floor(min(heat.mul(3.4), 2.0).add(0.98).sub(rank)).clamp(0.0, 2.0))
    })
    return { heat, tint }
}

// The sheath's radius beside the star's middle
const BESIDE = 1.31
const REACH = 1.9
/* The gas that flows around a star that is hit, as a far half behind it and a near half over it. `colors` are the star's, `blast` the nova's. */
export const createSheath = (u: ImpactUniforms, colors: readonly UV4[], blast: readonly UV4[]) => {
    const frame = uniform(256)
    // Art pixels in the star's radius
    const ball = uniform(50)
    const age = uniform(0)
    // How far in front of the star's middle the bow stands
    const apex = uniform(1.14)
    // The sheath is a paraboloid around the way to the nova
    const flare = apex.div(BESIDE * BESIDE)
    const ditherMode = createDitherMode()
    // Unit vectors in the view's axes: to the nova, along the orbit, and along its pole
    const [toward, side, pole] = [uniform(new Vector3(0, 0, 1)), uniform(new Vector3(1, 0, 0)), uniform(new Vector3(0, 1, 0))]
    // Which way round the bow the blast is strongest, 0–1 long
    const lop = uniform(new Vector2(0.6, 0.3))
    const half = (near: boolean): Mesh => {
        const spot = varying(vec2(positionGeometry.xy).mul(ball.mul(2 * REACH).add(2.0).div(frame).min(1.0))) as unknown as NV2
        const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
        material.positionNode = vec3(spot, 0.0) as NV3
        material.fragmentNode = Fn(() => {
            const raw = vec2(spot.x.add(0.5), float(0.5).sub(spot.y)).toVar()
            const rank = ditherRank(raw, frame, ditherMode).toVar()
            const at = floor(raw.mul(frame)).sub(frame.mul(0.5)).div(ball).toVar()
            const out = vec4(0.0).toVar()
            const square = dot(at, at).toVar()
            const level = dot(at, toward.xy).toVar()
            const a = max(toward.z.mul(toward.z).oneMinus().mul(flare), 0.02).toVar()
            const b = toward.z.mul(level.mul(flare).mul(-2.0).add(1.0)).toVar()
            const c = square.sub(level.mul(level)).mul(flare).add(level).sub(apex)
            const inside = b.mul(b).sub(a.mul(c).mul(4.0)).toVar()
            // The star covers the middle of the far half, even when it is flat or stretched
            If(u.power.greaterThan(0.0).and(inside.greaterThan(0.0)).and(square.lessThan(REACH * REACH)).and(square.greaterThan(near ? -1.0 : 0.45)), () => {
                const z = b.negate().add(sqrt(inside).mul(near ? 1 : -1)).div(a.mul(2.0)).toVar()
                const point = vec3(at, z).toVar()
                // Along the way to the nova: `apex` at the bow, below 0 behind the star
                const along = level.add(z.mul(toward.z)).toVar()
                const out3 = point.sub(toward.mul(along)).toVar()
                const wide = max(length(out3), 1e-3)
                const normal = out3.mul(flare).mul(2.0).add(toward).toVar()
                const slant = abs(normal.z).div(length(normal)).oneMinus().toVar()
                const around = vec2(dot(out3, side), dot(out3, pole)).div(wide).toVar()
                const strong = dot(around, lop).toVar()
                const tail = smoothstep(-0.95, 0.35, along.add(strong.mul(0.6))).mul(smoothstep(REACH * 0.7, REACH, sqrt(square)).oneMinus()).toVar()
                If(tail.greaterThan(0.02).and(u.wave.sub(u.away).add(along).greaterThan(-0.85)), () => {
                    // Bends the streaks, and keeps them from meeting in one point at the bow
                    const swirl = vec2(around.y.negate(), around.x).mul(sin(along.mul(3.4).add(strong.mul(5.0))).mul(0.24))
                    const streak = around.add(swirl).mul(smoothstep(0.0, 1.0, wide).mul(3.6).add(0.5))
                    const flow = abs((solidNoise(vec3(streak, along.mul(1.9).add(age.mul(22.0))) as NV3, uint(u.salt)) as NF).mul(2.0).sub(1.0)).toVar()
                    const come = smoothstep(0.0, 0.5, u.wave.sub(u.away).add(along).add(strong.mul(0.5)).add(flow.sub(0.4).mul(0.7)))
                    const bow = smoothstep(apex.mul(0.5), apex, along)
                    const heat = slant.mul(slant).mul(0.8).add(bow.mul(0.6)).add(flow.sub(0.34).mul(1.5)).add(strong.mul(0.35)).mul(come).mul(tail).mul(u.power).add(near ? 0.0 : -0.1).toVar()
                    const cool = stepped(heat, rank, HEAT.map((slot) => colors[slot]!), 0.8)
                    const hot = stepped(heat, rank, HEAT.map((slot) => blast[slot]!), 0.8)
                    out.assign(mix(cool, hot, along.add(flow.mul(0.5)).add(rank.mul(0.3)).greaterThan(0.85).select(1.0, 0.0)))
                })
            })
            If(out.w.lessThan(0.5), () => { Discard() })
            return out
        })()
        const mesh = new Mesh(new PlaneGeometry(1, 1), material)
        mesh.frustumCulled = false
        return mesh
    }
    return { frame, ball, age, apex, ditherMode, toward, side, pole, lop, far: half(false), near: half(true) }
}
