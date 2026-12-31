import { Mesh, MeshBasicNodeMaterial, type InstancedBufferGeometry } from 'three/webgpu'
import { Discard, Fn, If, clamp, depth, dot, float, floor, length, max, min, mix, positionGeometry, select, smoothstep, sqrt, vec3, vec4 } from 'three/tsl'
import { headOn } from '../../../shared/star/prominences/parts.js'
import { drawRope, readRope } from '../../../shared/star/prominences/ropes.js'
import { edgeBound } from '../../../shared/star/tide.js'
import type { NF, NV2, NV3, NV4 } from '../../common'
import { discDepth, edgeColor, facingOf, flat, levelToArt, placeCorner, starToLevel, toDisc } from './parts'
import type { FireKnobs } from '.'
import { RIM_CUT, artRank, bulge } from '../shape'
import type { StarShared } from '../uniforms'

export const createRopes = (u: StarShared, knobs: FireKnobs, geometry: InstancedBufferGeometry): Mesh => {
    const rope = readRope()
    const project = (at: NV3): NV3 => {
        const level = starToLevel(u, at).toVar()
        // z is above 0 on the near side, which a squash tilts
        return vec3(levelToArt(u, level.xy.mul(bulge(u, level.xy))), starToLevel(u, at.div(vec3(1.0, u.squash.mul(u.squash), 1.0))).z)
    }
    const place = (end: NV4) => Fn(() => vec4(project(end.xyz), end.w))()
    // One node each, so the vertex shader finds every place once
    const [from, to, before, after] = [place(rope.from), place(rope.to), place(rope.before), place(rope.after)]
    const a = flat(from)
    const b = flat(to)
    const end = flat(rope.ends)
    const look = flat(Fn(() => vec4(rope.look.xyz, headOn(facingOf(u, rope.root.xyz)).mul(float(1.0).sub(rope.look.w))))())

    // Directions at both ends, shared with the next piece, so pieces meet on one line
    const turns = flat(Fn(() => {
        const unit = (v: NV2): NV2 => v.div(max(length(v), 0.0001))
        return vec4(unit(to.xy.sub(before.xy)), unit(after.xy.sub(from.xy)))
    })())
    const stops = flat(Fn(() => vec4(rope.before.w, rope.after.w, rope.look.w, 0.0))())

    const material = new MeshBasicNodeMaterial({ transparent: true })
    const corner = Fn(() => {
        const margin = max(rope.ends.x, rope.ends.y).mul(u.pixels).mul(0.5).add(1.0).toVar()
        return mix(floor(min(from.xy, to.xy).sub(margin).sub(knobs.slack)), floor(max(from.xy, to.xy).add(margin).add(knobs.slack)).add(1.0), positionGeometry.xy)
    })()
    const { raw, position } = placeCorner(u, corner)
    material.positionNode = position

    const [white, bright, warm, shade, dark, vein] = u.colors
    const [ember, coal] = [u.colors[10]!, u.colors[11]!]
    material.fragmentNode = Fn(() => {
        const texel = floor(raw.mul(u.frame)).toVar()
        const way = b.xy.sub(a.xy).toVar()
        const gap = texel.sub(a.xy).toVar()
        const long = max(length(way), 0.0001).toVar()
        // A bend tighter than the rope is wide, or one seen end-on, has no shared line, so its pieces overlap
        const tight = length(turns.xy.sub(turns.zw)).mul(max(end.x, end.y).mul(u.pixels).mul(0.6)).greaterThan(long)
            .or(min(dot(turns.xy, way), dot(turns.zw, way)).lessThan(long.mul(0.35))).toVar()
        const begun = dot(gap, turns.xy).toVar()
        const left = dot(way.sub(gap), turns.zw).toVar()
        const near = float(-1.0).toVar()
        const color = vec4(coal).toVar()
        const rank = artRank(u, raw).toVar()
        const mine = tight.or(begun.greaterThanEqual(0.0).or(stops.x.greaterThanEqual(0.5)).and(left.greaterThanEqual(0.0).or(stops.y.greaterThanEqual(0.5))))
        const t = clamp(select(tight, dot(gap, way).div(long.mul(long)), max(begun, 0.0).div(max(max(begun, 0.0).add(max(left, 0.0)), 0.0001))), 0.0, 1.0).toVar()
        const off = gap.sub(way.mul(t)).toVar()
        const wide = max(mix(end.x, end.y, t).mul(u.pixels).mul(0.5), 0.72).toVar()
        const away = sqrt(dot(off, off)).toVar()
        // Nested, because a discarded pixel still runs the rest of its shader
        If(mine.and(away.lessThanEqual(wide)), () => {
            const { disc, swell } = toDisc(u, texel)
            If(edgeBound(u).greaterThan(0.0), () => { disc.divAssign(swell()) })
            const deep = discDepth(disc).toVar()
            const inside = deep.greaterThan(RIM_CUT).toVar()
            // By the rope's middle; the ground under this pixel slices a wide rope lengthwise
            If(inside.not().or(mix(a.z, b.z, t).greaterThanEqual(0.0)), () => {
                const side = select(way.x.mul(off.y).sub(way.y.mul(off.x)).lessThan(0.0), float(-1.0), float(1.0))
                const across = clamp(away.sub(0.4).div(max(wide.sub(0.4), 0.3)), 0.0, 1.0).mul(side).toVar()
                const put = (level: NF, least: number, paint: typeof ember): void => { If(level.greaterThanEqual(least), () => { color.assign(paint) }) }
                drawRope({
                    along: mix(a.w, b.w, t), across, fuel: mix(end.z, end.w, t).toVar(), wide, bump: off.div(max(wide, 1.0)), deep, inside,
                    salt: look.x, glow: look.y, tear: look.z, turned: look.w, steady: stops.z,
                }, knobs, {
                    ribbon: ({ over, solid: smooth, lively, strength }) => {
                        const solid = smooth.add(rank.sub(0.5).mul(0.5).mul(lively)).toVar()
                        If(over.greaterThanEqual(rank.mul(0.98).add(0.01)).and(solid.greaterThanEqual(0.12)), () => {
                            const depthOf = floor(strength.mul(2.0).add(3.4)).add(select(solid.greaterThanEqual(0.5), 0.0, -1.0)).toVar()
                            color.assign(warm!)
                            put(depthOf, 3, shade!)
                            put(depthOf, 4, dark!)
                            put(depthOf, 5, vein!)
                            near.assign(solid.mul(0.05))
                        })
                    },
                    plasma: (heat) => {
                        If(heat.mul(3.3).greaterThanEqual(0.5), () => {
                            const level = max(floor(heat.mul(3.3).add(0.5).add(rank.sub(0.5).mul(knobs.hatch))), 1.0).toVar()
                            color.xyz.assign(edgeColor(u, knobs.soft, smoothstep(4.0, 7.0, wide), rank, level))
                            put(level, 2, ember)
                            put(level, 3, warm!)
                            put(level, 4, bright!)
                            put(level, 5, white!)
                            near.assign(clamp(heat.mul(0.4), 0.0, 0.6).add(0.15))
                        })
                    },
                })
            })
        })
        If(near.lessThan(0.0), () => { Discard() })
        depth.assign(float(0.9).sub(near)).toStack()
        return vec4(color.xyz, 1.0)
    })()

    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return mesh
}
