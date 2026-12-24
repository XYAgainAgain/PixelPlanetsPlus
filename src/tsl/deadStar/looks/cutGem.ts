import { Vector3 } from 'three/webgpu'
import { If, abs, clamp, dot, float, max, min, mix, normalize, refract, select, sign, smoothstep, sqrt, step, vec3, vec4 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, hashCell } from '../../star/noise'
import { cellAt } from '../../star/pose'
import { mix as mixed } from '../../star/prominences/growth'
import { askewAt, cellVector, saltAt } from '../tables'
import { salted } from './parts'
import type { Crystal } from './contract'

/* x, y, z, most lean, distance in star radii, spread. No negative parts, so mirroring keeps the stone convex. */
const CUTS = [
    [1, 0, 0, 0.5, 1.0, 0.04], [0, 1, 0, 0.6, 1.03, 0.08], [0, 0, 1, 0.6, 1.03, 0.08],
    [1, 1, 1, 0.5, 1.1, 0.1], [1, 1, 0, 0.35, 1.1, 0.1], [0, 1, 1, 0.35, 1.1, 0.1], [1, 0, 1, 0.35, 1.1, 0.1],
    [1, 0.45, 0.45, 0.3, 1.08, 0.05], [0.45, 1, 0.45, 0.3, 1.09, 0.06], [0.45, 0.45, 1, 0.3, 1.09, 0.06],
    [1, 0.2, 0.75, 0.2, 1.1, 0.05], [0.75, 1, 0.2, 0.2, 1.1, 0.05],
] as const
const STARTS = 5

export const cutGem: Crystal = (u, k, table) => {
    // xyz: way over distance, w: index
    const cuts = table(CUTS.length, (rows) => {
        const dice = [0, 1, 2, 3].map((i) => cellAt(i, 7, 1, saltAt(u, 214)))
        const small = Math.min(1, Math.max(-0.35, (k.cells.value - 3) / 6))
        CUTS.forEach(([x, y, z, lean, far, spread], i) => {
            const [a, b, c] = dice[i % 4]!
            const die = i < 4 ? [a, b, c] as const : i < 8 ? [b, c, a] as const : [c, a, b] as const
            // A lean of exactly 0 lets one face span a mirror
            const way = new Vector3(...[x, y, z].map((part, axis) => part + Math.max(die[axis]! - 0.35, 0) * lean) as [number, number, number]).normalize()
            // 9 puts cuts past the octaves out of the stone's reach
            const late = i >= k.octaves.value * 1.5 + 3 ? 9 : 0
            rows[i]!.set(...way.divideScalar(mixed(far + die[1] * spread, 1.02 + die[1] * 0.06, small) + late).toArray(), i)
        })
    })
    const sights = table(2, ([eye, lamp]) => {
        const viewer = u.viewer.value
        const over = new Vector3().crossVectors(viewer, new Vector3(0, 1, 0)).multiplyScalar(0.5)
        eye!.set(...askewAt(viewer).toArray(), 0)
        lamp!.set(...askewAt(viewer.clone().multiplyScalar(0.75).add(new Vector3(0, -0.62, 0)).add(over).normalize()).toArray(), 0)
    })
    const starts = table(STARTS, (rows) => { rows.forEach((row, i) => { row.set(...cellVector(i, 3, 5, saltAt(u, 214)).subScalar(0.5).normalize().toArray(), 0) }) })
    const each = CUTS.map((_, i) => cuts.element(i))
    return (at) => {
        const salt = salted(u, 214)
        const stone = askew(at).toVar()
        const [eye, lamp] = [sights.element(0).xyz, sights.element(1).xyz]

        const faceAt = (spot: NV3) => {
            const best = float(0.0).toVar()
            const face = vec4(0.0).toVar()
            each.forEach((cut) => {
                const reach = dot(spot, cut.xyz).toVar()
                face.assign(select(reach.greaterThan(best), cut, face))
                best.assign(max(best, reach))
            })
            return { best, face }
        }
        /* The stone is convex and flat-faced, so a few steps land exactly */
        const meet = (from: NV3, way: NV3, start: NF, steps: number) => {
            const far = float(start).toVar()
            const point = from.add(way.mul(far)).toVar()
            const { best, face } = faceAt(abs(point))
            for (let i = 0; i < steps; i += 1) {
                far.subAssign(best.sub(1.0).div(max(dot(face.xyz.mul(sign(point)), way), 0.08)))
                point.assign(from.add(way.mul(far)))
                const next = faceAt(abs(point))
                best.assign(next.best)
                face.assign(next.face)
            }
            return { point, best, face }
        }
        const { point, best, face } = meet(stone, eye, float(0.07).div(max(dot(at, u.viewer), 0.2)), 2)
        const side = sign(point).toVar()
        const spot = abs(point).toVar()
        // Star radii
        const edge = float(9.0).toVar()
        const other = vec3(0.0).toVar()
        const rival = (cut: NV3, skip: NF): void => {
            const gap = best.sub(dot(spot, cut)).div(max(sqrt(dot(face.xyz.sub(cut), face.xyz.sub(cut))), 0.001)).add(skip.mul(9.0)).toVar()
            other.assign(select(gap.lessThan(edge), cut, other))
            edge.assign(min(edge, gap))
        }
        each.forEach((cut, i) => { rival(cut.xyz, step(abs(face.w.sub(i)), 0.5)) })
        for (const mirror of [vec3(-1, 1, 1), vec3(1, -1, 1), vec3(1, 1, -1)]) {
            const twin = face.xyz.mul(mirror).toVar()
            rival(twin, step(dot(abs(twin.sub(face.xyz)), vec3(1.0)), 0.01))
        }

        const flat = normalize(face.xyz).toVar()
        const look = eye.mul(side).toVar()
        const lit = lamp.mul(side).toVar()
        const half = normalize(look.add(lit)).toVar()
        const shade = (way: NV3): NF => dot(way, lit).mul(0.8).sub(0.08)
        // Wide enough to swell for 1/3 s at the fastest Rotation
        const flash = (way: NV3): NF => smoothstep(0.92, 0.995, dot(way, half)).mul(0.7)
        // A face that spans a mirror has one tone on both sides
        const id = hashCell(side.mul(step(0.001, face.xyz)).mul(vec3(1, 2, 4)).add(face.w.mul(9.0)), salt).toVar()
        const tone = shade(flat).toVar()

        const ray = refract(look.negate(), flat, float(1 / 1.9)).toVar()
        const deep = meet(spot, ray, dot(spot, ray).mul(-2.0).add(0.3), 1)
        const glint = dot(normalize(deep.face.xyz).mul(sign(deep.point)), lit).toVar()
        const inner = select(glint.greaterThan(0.45), select(tone.lessThan(0.25), 0.34, 0.2), select(glint.lessThan(-0.3), float(-0.16), float(0.0)))

        // Steady light stops short of white, so white always means a flash
        const heat = min(tone.add(id.x.sub(0.5).mul(0.2)).add(inner), 0.56).add(flash(flat)).add(smoothstep(0.9, 0.985, glint).mul(0.4)).toVar()
        If(edge.lessThan(max(float(0.009), float(1.3).div(u.pixels))), () => {
            const next = normalize(other).toVar()
            const between = normalize(flat.add(next)).toVar()
            heat.assign(shade(between).add(flash(between)).add(smoothstep(0.3, 0.5, min(tone, shade(next))).mul(0.4)))
        })

        const grown = float(1.0).toVar()
        If(k.grown.lessThan(1.0), () => {
            const seen = mix(point, flat.mul(side), 0.7).toVar()
            const near = float(-1.0).toVar()
            for (let i = 0; i < STARTS; i += 1) near.assign(max(near, dot(seen, starts.element(i).xyz)))
            const away = max(float(1.0).sub(near).mul(1.1).add(id.y.sub(0.5).mul(0.16)), 0.0).toVar()
            // Most of a ball lies near some start, so early growth is slowed
            grown.assign(k.grown.sub(clamp(sqrt(away.mul(sqrt(away))), 0.01, 0.97)))
        })
        return {
            // Evens out the host's edge shade, so a face stays flat
            heat: heat.add(float(1.0).sub(dot(at, u.viewer)).mul(0.26)).add(smoothstep(0.0, max(float(0.035), float(1.6).div(u.pixels)), grown).oneMinus().mul(0.6)),
            solid: step(0.0, grown),
        }
    }
}
