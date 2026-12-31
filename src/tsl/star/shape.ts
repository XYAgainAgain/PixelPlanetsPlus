import { BufferAttribute, BufferGeometry } from 'three/webgpu'
import { Fn, If, cos, dot, float, floor, int, length, max, normalize, positionGeometry, select, sin, sqrt, varying, vec2, vec3, vec4 } from 'three/tsl'
import { starBulge } from '../../shared/star/shape.js'
import { edgeBound, tideEdge } from '../../shared/star/tide.js'
import { type NF, type NV2, type NV3, type NV4 } from '../common'
import { ditherRank } from '../lighting'
import { timeOf } from './looks/parts'
import type { StarShared, StarTide } from './uniforms'

const TURN = 2 * Math.PI
// Above 0, so rounding leaves no lone pixels at the four sides
export const RIM_CUT = 0.02

/* `raw` is 0–1 on the picture, y down. Returns star radii from the center: x right, y down. */
export const artPixel = (u: StarShared, raw: NV2): NV2 => floor(raw.mul(u.frame)).sub(u.frame.mul(0.5)).mul(2.0).div(u.pixels)
export const artRank = (u: StarShared, raw: NV2): NF => ditherRank(raw, u.frame, u.ditherMode, u.ditherCropOffset)

/* Screen → level: undoes the Tilt, so y runs along the pole's lean */
export const toLevel = (u: StarShared, flat: NV2): NV2 => {
    const c = cos(u.tilt)
    const s = sin(u.tilt)
    return vec2(flat.x.mul(c).sub(flat.y.mul(s)), flat.x.mul(s).add(flat.y.mul(c)))
}

/* Level → the star's frame, which turns with the surface; y runs through the poles */
export const toStar = (u: StarShared, level: NV3): NV3 => {
    const back = level.y.mul(sin(u.tip)).add(level.z.mul(cos(u.tip))).toVar()
    return vec3(
        level.x.mul(cos(u.turn)).sub(back.mul(sin(u.turn))),
        level.y.mul(cos(u.tip)).sub(level.z.mul(sin(u.tip))),
        level.x.mul(sin(u.turn)).add(back.mul(cos(u.turn))),
    )
}

/* Edge distance over a round star's, toward `level`. pointOnStar in pose.ts mirrors it. */
export const bulge = (u: StarShared, level: NV2): NF => {
    const rim = toStar(u, vec3(normalize(level.add(vec2(0.000001, 0.0))), 0.0)).toVar()
    const edge = starBulge(rim, u.salt, u.outline, timeOf(u))
    return u.tide ? edge.mul(tideEdge(u.tide, normalize(level.add(vec2(0.000001, 0.0))))) : edge
}

/* xyz: a unit direction in the star's frame. w: 1 mid-disc, 0 at the edge, negative outside. Mirrored by pointOnStar in pose.ts. */
export const surfacePoint = (u: StarShared) => Fn(([flat]: [NV2]): NV4 => {
    const level = toLevel(u, flat).toVar()
    level.divAssign(bulge(u, level))
    const c = cos(u.tip).toVar()
    const s = sin(u.tip).toVar()
    const flatten = float(1.0).div(u.squash.mul(u.squash)).toVar()
    const a = s.mul(s).mul(flatten).add(c.mul(c)).toVar()
    const b = level.y.mul(s).mul(c).mul(float(1.0).sub(flatten)).toVar()
    const k = level.x.mul(level.x).add(level.y.mul(level.y).mul(c.mul(c).mul(flatten).add(s.mul(s)))).sub(1.0).toVar()
    const inside = b.mul(b).sub(a.mul(k)).div(a).toVar()
    const z = sqrt(max(inside, 0.0)).mul(sqrt(a)).sub(b).div(a).toVar()
    const pole = level.y.mul(c).sub(z.mul(s)).div(u.squash).toVar()
    const back = level.y.mul(s).add(z.mul(c)).toVar()
    const at = vec3(level.x.mul(cos(u.turn)).sub(back.mul(sin(u.turn))), pole, level.x.mul(sin(u.turn)).add(back.mul(cos(u.turn))))
    return vec4(at, sqrt(max(inside, 0.0)).sub(max(inside.negate(), 0.0)))
})

/* x: surface height toward the viewer, y: 1 inside the drawn outline */
export const starFace = (u: StarShared, flat: NV2): NV2 => {
    const out = vec2(0.0).toVar()
    If(length(flat).lessThan(edgeBound(u).add(1.0)), () => {
        const level = toLevel(u, flat).toVar()
        const edge = float(1.0).toVar()
        If(edgeBound(u).greaterThan(0.0), () => { edge.assign(bulge(u, level)) })
        level.divAssign(edge)
        const [c, s] = [cos(u.tip).toVar(), sin(u.tip).toVar()]
        // Mirrors surfacePoint
        const flatten = float(1.0).div(u.squash.mul(u.squash)).toVar()
        const a = s.mul(s).mul(flatten).add(c.mul(c)).toVar()
        const b = level.y.mul(s).mul(c).mul(float(1.0).sub(flatten)).toVar()
        const k = level.x.mul(level.x).add(level.y.mul(level.y).mul(c.mul(c).mul(flatten).add(s.mul(s)))).sub(1.0)
        const inside = b.mul(b).sub(a.mul(k)).div(a).toVar()
        If(inside.greaterThan(RIM_CUT ** 2), () => { out.assign(vec2(sqrt(inside).mul(sqrt(a)).sub(b).div(a).mul(edge), 1.0)) })
    })
    return out
}

/* `face` of a StarHost, for the star's rings */
export const ringFace = (u: StarShared) => (middle: NV2): NV2 => {
    const at = starFace(u, middle.mul(2.0).div(u.pixels)).toVar()
    return vec2(at.x.mul(u.pixels).mul(0.5), at.y)
}

const SIDES = 48
// Art pixels
const MARGIN = 2
/* A teardrop's edge at a corner of the disc. A point that falls between two corners needs both to reach as far as it does. */
const cornerEdge = (tide: StarTide, way: NV2): NF => {
    const beside = tide.point.z.greaterThan(0.5).and(dot(way, tide.point.xy).greaterThan(Math.cos(1.5 * TURN / SIDES)))
    return max(tideEdge(tide, way), select(beside, float(1.0).div((tide.lobe.element(int(0)) as unknown as NV4).x), 1.0))
}
export const createDisc = (u: StarShared) => {
    const spots = [0, 0, 0]
    const faces: number[] = []
    for (let i = 0; i < SIDES; i += 1) {
        const angle = i / SIDES * TURN
        spots.push(Math.cos(angle), Math.sin(angle), 0)
        faces.push(0, (i + 1) % SIDES + 1, i + 1)
    }
    const raw = varying(Fn(() => {
        const [c, s] = [cos(u.tip), sin(u.tip)]
        const tall = sqrt(c.mul(c).mul(u.squash).mul(u.squash).add(s.mul(s)))
        const reach = vec2(1.0, tall).mul(u.outline.add(1.0)).mul(u.pixels.mul(0.5)).add(MARGIN).div(Math.cos(Math.PI / SIDES))
        const round = positionGeometry.xy.mul(reach)
        const level = (u.tide ? round.mul(cornerEdge(u.tide, normalize(round.add(vec2(0.000001, 0.0)))).max(1.0).sub(1.0).mul(1.2).add(1.0)) : round).toVar()
        const [ct, st] = [cos(u.tilt), sin(u.tilt)]
        return vec2(level.x.mul(ct).add(level.y.mul(st)), level.y.mul(ct).sub(level.x.mul(st))).div(u.frame).add(0.5)
    })()) as unknown as NV2
    return {
        geometry: new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(spots), 3)).setIndex(faces),
        raw,
        position: vec3(raw.x.sub(0.5), float(0.5).sub(raw.y), 0.0),
    }
}
