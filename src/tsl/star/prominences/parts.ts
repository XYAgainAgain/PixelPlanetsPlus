import { Discard, Fn, If, abs, clamp, cos, float, length, normalize, select, sin, sqrt, varying, vec2, vec3 } from 'three/tsl'
import type { NF, NV2, NV3, NV4 } from '../../common'
import { bulge, toLevel } from '../shape'
import type { Point } from './growth'
import type { StarShared } from '../uniforms'

export { LAP, flowNoise } from '../../../shared/star/prominences/parts.js'

export const flat = (node: NV4): NV4 => varying(node).setInterpolation('flat') as unknown as NV4
/* `corner` is in art pixels */
export const placeCorner = (u: StarShared, corner: NV2): { raw: NV2, position: NV3 } => ({
    raw: varying(corner.div(u.frame)) as unknown as NV2,
    position: Fn(() => {
        const at = corner.div(u.frame).toVar()
        return vec3(at.x.sub(0.5), float(0.5).sub(at.y), 0.0)
    })(),
})

/* Star's frame → level: x and y as on the disc, z toward the viewer */
export const starToLevel = (u: StarShared, at: NV3): NV3 => {
    const back = at.z.mul(cos(u.turn)).sub(at.x.mul(sin(u.turn))).toVar()
    return vec3(
        at.x.mul(cos(u.turn)).add(at.z.mul(sin(u.turn))),
        at.y.mul(cos(u.tip)).add(back.mul(sin(u.tip))),
        back.mul(cos(u.tip)).sub(at.y.mul(sin(u.tip))),
    )
}

/* `at` is a unit direction; 1 faces the viewer, 0 is the edge of the disc */
export const facingOf = (u: StarShared, at: NV3): NF => starToLevel(u, normalize(at.div(vec3(1.0, u.squash, 1.0)))).z

/* Mirrors facingOf() on the CPU */
export const facingAt = (u: StarShared, [x, y, z]: Point): number => {
    const [turn, tip, up] = [u.turn.value, u.tip.value, y / u.squash.value]
    return ((z * Math.cos(turn) - x * Math.sin(turn)) * Math.cos(tip) - up * Math.sin(tip)) / Math.hypot(x, up, z)
}

export const levelToArt = (u: StarShared, level: NV2): NV2 => {
    const [c, s] = [cos(u.tilt), sin(u.tilt)]
    return vec2(level.x.mul(c).add(level.y.mul(s)), level.y.mul(c).sub(level.x.mul(s))).mul(u.pixels.mul(0.5)).add(u.frame.mul(0.5))
}

/* Height over width of the disc's outline. Mirrored by tallOf() in ../../../shared/star/corona/source.js. */
export const discTall = (u: StarShared): NF => {
    const [c, s] = [cos(u.tip), sin(u.tip)]
    return sqrt(c.mul(c).mul(u.squash).mul(u.squash).add(s.mul(s)))
}

/* Art pixel → a disc of radius 1, whatever the squash; `swell` is the edge's bulge there */
export const toDisc = (u: StarShared, texel: NV2) => {
    const level = toLevel(u, texel.sub(u.frame.mul(0.5)).mul(2.0).div(u.pixels)).toVar()
    return { disc: vec2(level.x, level.y.div(discTall(u))).toVar(), swell: (): NF => bulge(u, level) }
}

/* Mirrors surfacePoint().w on that disc: 0 at the edge, 1 in the middle */
export const discDepth = (disc: NV2): NF => {
    const far = length(disc).toVar()
    return sqrt(clamp(float(1.0).sub(far.mul(far)), 0.0, 1.0))
}

/* Soft edges drop pixels only as `wide` nears 1, because thin strands break into dots */
export const edgeColor = (u: StarShared, soft: NF, wide: NF, rank: NF, level: NF): NV3 => {
    const half = soft.mul(0.5)
    If(level.lessThan(2.0).and(rank.lessThan(half.mul(wide))), () => { Discard() })
    return select(abs(rank.sub(0.5)).greaterThanEqual(float(0.5).sub(half)), u.colors[10]!.xyz, u.colors[11]!.xyz) as unknown as NV3
}
