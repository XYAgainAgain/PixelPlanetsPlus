import { Mesh, MeshBasicNodeMaterial, type InstancedBufferGeometry } from 'three/webgpu'
import { Discard, Fn, If, abs, clamp, cross, depth, dot, float, floor, max, mix, normalize, positionGeometry, select, sign, vec2, vec3, vec4 } from 'three/tsl'
import { burstRoom, drawBurst, readBurst } from '../../../shared/star/prominences/bursts.js'
import { headOn } from '../../../shared/star/prominences/parts.js'
import { edgeBound } from '../../../shared/star/tide.js'
import type { NF, NV2, NV3 } from '../../common'
import { discTall, edgeColor, facingOf, flat, levelToArt, placeCorner, starToLevel, toDisc } from './parts'
import type { FireKnobs } from '.'
import { artRank } from '../shape'
import type { StarShared } from '../uniforms'

export const createBursts = (u: StarShared, knobs: FireKnobs, geometry: InstancedBufferGeometry): Mesh => {
    const burst = readBurst()
    const upright = (): NV3 => normalize(burst.at.xyz.div(vec3(1.0, u.squash, 1.0)))
    // The ground's middle and its normal, as seen
    const base = Fn(() => vec4(starToLevel(u, burst.at.xyz.mul(vec3(1.0, u.squash, 1.0))).xy, starToLevel(u, upright()).xy))()
    const axes = Fn(() => {
        const up = upright().toVar()
        const way = burst.way.xyz
        const one = normalize(way.sub(up.mul(dot(up, way)))).toVar()
        return vec4(starToLevel(u, one).xy, starToLevel(u, cross(up, one)).xy)
    })()
    const turned = Fn(() => headOn(facingOf(u, burst.at.xyz)))()

    const corner = Fn(() => {
        const size = burst.size
        const scale = burst.at.w
        const middle = base.xy.add(base.zw.mul(size.w).mul(scale).mul(0.65))
        const margin = burstRoom(burst).mul(scale).mul(edgeBound(u).add(1.0)).add(edgeBound(u).mul(size.w.mul(scale).add(1.0))).mul(u.pixels).mul(0.5).add(2.0).add(knobs.slack).toVar()
        const art = levelToArt(u, middle).toVar()
        return select(turned.greaterThan(0.01), mix(floor(art.sub(margin)), floor(art.add(margin)).add(1.0), positionGeometry.xy), vec2(0.0))
    })()
    const { raw, position } = placeCorner(u, corner)
    const seen = flat(base)
    const plane = flat(axes)
    const spot = flat(Fn(() => vec4(burst.at.w, burst.way.w, turned, burst.left))())
    const size = flat(burst.size)
    const look = flat(burst.look)

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = position

    const [white, bright] = u.colors
    const ember = u.colors[10]!
    material.fragmentNode = Fn(() => {
        const texel = floor(raw.mul(u.frame)).toVar()
        const rank = artRank(u, raw).toVar()
        const { disc, swell } = toDisc(u, texel)
        const level = disc.mul(vec2(1.0, discTall(u))).div(swell()).sub(seen.xy).div(spot.x).toVar()
        const area = plane.x.mul(plane.w).sub(plane.y.mul(plane.z)).toVar()
        const over = sign(area).div(max(abs(area), 0.05)).toVar()
        // Screen → the plane `lift` above the ground, in sizes
        const onPlane = (lift: NF): NV2 => {
            const p = level.sub(seen.zw.mul(lift)).toVar()
            return vec2(p.x.mul(plane.w).sub(p.y.mul(plane.z)), p.y.mul(plane.x).sub(p.x.mul(plane.y))).mul(over)
        }
        const heat = drawBurst({ onPlane, salt: spot.y, size, look, width: spot.x.mul(u.pixels), turned: spot.z, left: spot.w }).toVar()

        If(heat.mul(4.6).lessThan(0.6), () => { Discard() })
        const step = max(floor(heat.mul(4.6).add(0.4).add(rank.sub(0.5).mul(knobs.hatch))), 1.0).toVar()
        const color = vec4(edgeColor(u, knobs.soft, float(0.0), rank, step), 1.0).toVar()
        // Skips the surface's color, which vanishes against the disc
        If(step.greaterThanEqual(2.0), () => { color.assign(ember) })
        If(step.greaterThanEqual(4.0), () => { color.assign(bright!) })
        If(step.greaterThanEqual(5.0), () => { color.assign(white!) })
        depth.assign(float(0.7).sub(clamp(heat.mul(0.3), 0.0, 0.5))).toStack()
        return vec4(color.xyz, 1.0)
    })()

    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return mesh
}
