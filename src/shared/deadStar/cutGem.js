import { If, abs, clamp, dot, float, max, min, mix, normalize, refract, select, sign, smoothstep, sqrt, step, vec3, vec4 } from 'three/tsl'
import { hashCell } from '../noise.js'
import { askew, salted } from '../star/parts.js'
import { mix as mixed } from '../star/prominences/curve.js'
import { askewAt, cellAt, cellVector, cross, plus, saltAt, scaled, shifted, unit } from './numbers.js'

/* x, y, z, most lean, distance in star radii, spread. No negative parts, so mirroring keeps the stone convex. */
const CUTS = [
    [1, 0, 0, 0.5, 1.0, 0.04], [0, 1, 0, 0.6, 1.03, 0.08], [0, 0, 1, 0.6, 1.03, 0.08],
    [1, 1, 1, 0.5, 1.1, 0.1], [1, 1, 0, 0.35, 1.1, 0.1], [0, 1, 1, 0.35, 1.1, 0.1], [1, 0, 1, 0.35, 1.1, 0.1],
    [1, 0.45, 0.45, 0.3, 1.08, 0.05], [0.45, 1, 0.45, 0.3, 1.09, 0.06], [0.45, 0.45, 1, 0.3, 1.09, 0.06],
    [1, 0.2, 0.75, 0.2, 1.1, 0.05], [0.75, 1, 0.2, 0.2, 1.1, 0.05],
]
const STARTS = 5
// Rows: the cuts (way over distance, index), the eye and the lamp, then the places where growth starts
const EYE = CUTS.length
const LAMP = EYE + 1
const FIRST = LAMP + 1

const fill = (rows, { seed, cells, octaves, viewer }) => {
    const dice = [0, 1, 2, 3].map((i) => cellAt(i, 7, 1, saltAt(seed, 214)))
    const small = Math.min(1, Math.max(-0.35, (cells - 3) / 6))
    CUTS.forEach(([x, y, z, lean, far, spread], i) => {
        const [a, b, c] = dice[i % 4]
        const die = i < 4 ? [a, b, c] : i < 8 ? [b, c, a] : [c, a, b]
        // A lean of exactly 0 lets one face span a mirror
        const way = unit([x, y, z].map((part, axis) => part + Math.max(die[axis] - 0.35, 0) * lean))
        // 9 puts cuts past the octaves out of the stone's reach
        const late = i >= octaves * 1.5 + 3 ? 9 : 0
        rows[i].set(...scaled(way, 1 / (mixed(far + die[1] * spread, 1.02 + die[1] * 0.06, small) + late)), i)
    })
    const over = scaled(cross(viewer, [0, 1, 0]), 0.5)
    rows[EYE].set(...askewAt(viewer), 0)
    rows[LAMP].set(...askewAt(unit(plus(plus(scaled(viewer, 0.75), [0, -0.62, 0]), over))), 0)
    for (let i = 0; i < STARTS; i += 1) rows[FIRST + i].set(...unit(shifted(cellVector(i, 3, 5, saltAt(seed, 214)), -0.5)), 0)
}

const look = (at, seed, k, samples, _time, viewer, rows, soft = false) => {
    const each = CUTS.map((_, i) => rows.element(i))
    const salt = salted(seed, 214)
    const stone = askew(at).toVar()
    const [eye, lamp] = [rows.element(EYE).xyz, rows.element(LAMP).xyz]

    const faceAt = (spot) => {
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
    const meet = (from, way, start, steps) => {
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
    const { point, best, face } = meet(stone, eye, float(0.07).div(max(dot(at, viewer), 0.2)), 2)
    const side = sign(point).toVar()
    const spot = abs(point).toVar()
    // Star radii
    const edge = float(9.0).toVar()
    const other = vec3(0.0).toVar()
    const rival = (cut, skip) => {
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
    const seer = eye.mul(side).toVar()
    const lit = lamp.mul(side).toVar()
    const half = normalize(seer.add(lit)).toVar()
    const shade = (way) => dot(way, lit).mul(0.8).sub(0.08)
    // Wide enough to swell for 1/3 s at the fastest Rotation
    const flash = (way) => smoothstep(0.92, 0.995, dot(way, half)).mul(0.7)
    // A face that spans a mirror has one tone on both sides
    const id = hashCell(side.mul(step(0.001, face.xyz)).mul(vec3(1, 2, 4)).add(face.w.mul(9.0)), salt).toVar()
    const tone = shade(flat).toVar()

    const ray = refract(seer.negate(), flat, float(1 / 1.9)).toVar()
    const deep = meet(spot, ray, dot(spot, ray).mul(-2.0).add(0.3), 1)
    const glint = dot(normalize(deep.face.xyz).mul(sign(deep.point)), lit).toVar()
    const inner = select(glint.greaterThan(0.45), select(tone.lessThan(0.25), 0.34, 0.2), select(glint.lessThan(-0.3), float(-0.16), float(0.0)))

    // Steady light stops short of white, so white always means a flash
    const heat = min(tone.add(id.x.sub(0.5).mul(0.2)).add(inner), 0.56).add(flash(flat)).add(smoothstep(0.9, 0.985, glint).mul(0.4)).toVar()
    const rim = max(float(0.009), float(1.3).div(samples))
    const inside = soft ? heat.toVar() : null
    If(edge.lessThan(soft ? rim.mul(1.5) : rim), () => {
        const next = normalize(other).toVar()
        const between = normalize(flat.add(next)).toVar()
        heat.assign(shade(between).add(flash(between)).add(smoothstep(0.3, 0.5, min(tone, shade(next))).mul(0.4)))
        if (soft) heat.assign(mix(heat, inside, smoothstep(0.5, 1.5, edge.div(rim))))
    })

    const grown = float(1.0).toVar()
    If(k.grown.lessThan(1.0), () => {
        const seen = mix(point, flat.mul(side), 0.7).toVar()
        const near = float(-1.0).toVar()
        for (let i = 0; i < STARTS; i += 1) near.assign(max(near, dot(seen, rows.element(FIRST + i).xyz)))
        const away = max(float(1.0).sub(near).mul(1.1).add(id.y.sub(0.5).mul(0.16)), 0.0).toVar()
        // Most of a ball lies near some start, so early growth is slowed
        grown.assign(k.grown.sub(clamp(sqrt(away.mul(sqrt(away))), 0.01, 0.97)))
    })
    return {
        // Evens out the edge shade in heat.js, so a face stays flat
        heat: heat.add(float(1.0).sub(dot(at, viewer)).mul(0.26)).add(smoothstep(0.0, max(float(0.035), float(1.6).div(samples)), grown).oneMinus().mul(0.6)),
        solid: soft ? smoothstep(-0.012, 0.012, grown) : step(0.0, grown),
    }
}

export const cutGem = /*@__PURE__*/ Object.assign(look, { rows: FIRST + STARTS, fill })
