import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import {
    Discard, Fn, If, abs, atan, clamp, cos, depth, dot, float, floor, fract, length, max, min, mix, normalize, positionGeometry, pow, select, sin, smoothstep, step,
    varying, vec2, vec3, vec4,
} from 'three/tsl'
import type { NF, NV2 } from '../../common'
import { LAP, discDepth, discTall, edgeColor, flat, flowNoise, levelToArt, placeCorner, read, starToLevel, toDisc } from './parts'
import { BREATH, HOOP_ROOM, ROPE_ROOM, alongOf, type Site } from './growth'
import type { FireKnobs } from '.'
import { RIM_CUT, artRank } from '../shape'
import type { StarShared } from '../uniforms'

const MOST = 48
const ROOT = 0.05
// Half-widths from a row's middle to the far side of its last arch
const HOOP_SIDE = 1.5
const MOST_STRANDS = 5
const GOLDEN = 0.618034
const STEPS = 4

/* Each patch follows the outline, so its feet never leave the star */
export const createCards = (u: StarShared, knobs: FireKnobs) => {
    const geometry = new InstancedBufferGeometry()
    // x runs −1 to 1 along the outline, y from 0 at the ground to 1 at the top
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: 2 * STEPS + 2 }, (_, i) => [(i >> 1) * 2 / STEPS - 1, i % 2, 0]).flat()), 3))
    geometry.setIndex(Array.from({ length: STEPS }, (_, i) => [0, 2, 3, 0, 3, 1].map((n) => 2 * i + n)).flat())
    const make = (name: string): InstancedBufferAttribute => {
        const made = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
        geometry.setAttribute(name, made)
        return made
    }
    // Place in the star's frame, and 1 for a flame, 0 for an arch, −1 for an arcade
    const spots = make('cardAt')
    // Direction between the feet, and heat
    const ways = make('cardWay')
    // Half-width, height, salt, and breaths per loop
    const sizes = make('cardSize')
    const rolls = make('cardRolls')
    geometry.instanceCount = 0

    const squashed = vec3(1.0, u.squash, 1.0)

    // On the unit disc: direction, distance from the middle, and depth toward the viewer
    const foot = Fn(() => {
        const at = read('cardAt').xyz
        const level = starToLevel(u, at.mul(squashed)).toVar()
        const disc = vec2(level.x, level.y.div(discTall(u))).toVar()
        const far = length(disc).toVar()
        const toward = starToLevel(u, normalize(at.div(squashed))).z
        return vec4(disc.div(max(far, 0.0001)), min(far, 1.0), toward)
    })()
    // Half-width as seen, height as seen, 1 in front, and how far it has stood up
    const shape = Fn(() => {
        const { x: dx, y: dy, w: toward } = foot
        const way = starToLevel(u, read('cardWay').xyz)
        const facing = mix(0.82, 1.0, abs(way.y.mul(dx).sub(way.x.mul(dy)))).toVar()
        const front = step(0.0, toward).toVar()
        const up = select(front.greaterThan(0.5), float(1.0).sub(smoothstep(knobs.rim, knobs.face, toward)), float(1.0)).toVar()
        const size = read('cardSize')
        const breath = sin(fract(u.phase.mul(size.w)).add(read('cardRolls').x).mul(2 * Math.PI)).mul(BREATH - 1).add(1.0)
        return vec4(size.x.mul(facing), size.y.mul(breath).mul(up).mul(facing), front, up)
    })()

    const corner = Fn(() => {
        const flame = max(read('cardAt').w, 0.0).toVar()
        const tall = discTall(u).toVar()
        const pad = knobs.slack.add(3.0).mul(2.0).div(u.pixels).div(tall).toVar()
        const wide = min(shape.x.mul(mix(HOOP_SIDE, 1.0, flame)).add(shape.y.mul(flame).mul(1.05)).add(0.03).add(pad).div(max(foot.z, 0.3)), Math.PI).toVar()
        const bump = u.outline.add(1.0)
        // Star radii per disc radius on the way out, below 1 toward a flattened pole
        const slim = length(vec2(foot.x, foot.y.mul(tall))).toVar()
        const low = max(foot.z.sub(float(ROOT).div(slim)), 0.0).mul(max(float(1.0).sub(u.outline), 0.0))
        const dome = mix(1.0, 0.45, smoothstep(0.5, 1.0, abs(positionGeometry.x)))
        const rise = shape.y.mul(mix(knobs.thickness.mul(ROPE_ROOM - HOOP_ROOM).add(HOOP_ROOM), 1.0, flame)).div(slim).toVar()
        const high = foot.z.add(rise.mul(dome)).add(0.02).mul(bump).div(cos(wide.div(STEPS)))
        const turn = wide.mul(positionGeometry.x).toVar()
        const [c, s] = [cos(turn), sin(turn)]
        const way = vec2(foot.x.mul(c).sub(foot.y.mul(s)), foot.x.mul(s).add(foot.y.mul(c)).mul(tall))
        const far = select(positionGeometry.y.lessThan(0.5), max(low.sub(pad), 0.0), high.add(pad))
        // Under 3 art pixels tall it is only a stray dot
        const hidden = shape.w.lessThan(0.02).or(shape.y.mul(u.pixels).lessThan(6.0)).or(foot.w.lessThan(0.0).and(foot.z.add(rise).add(0.02).mul(bump).div(cos(wide.div(STEPS))).lessThan(float(1.0).sub(u.outline))))
        return select(hidden, vec2(0.0), levelToArt(u, way.mul(far)))
    })()
    const { raw, position } = placeCorner(u, corner)
    const a = flat(foot)
    const b = flat(shape)
    const size = flat(read('cardSize'))
    const odds = flat(read('cardRolls'))
    const kind = varying(vec2(read('cardAt').w, read('cardWay').w)).setInterpolation('flat') as unknown as NV2

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = position

    const headroom = knobs.thickness.mul(ROPE_ROOM - HOOP_ROOM).add(HOOP_ROOM)

    /* 1 in its core. `at` is in heights of the whole flame. */
    const lick = (at: NV2, root: NF, long: NF, wide: NF, curl: NF, ragged: NF): NF => {
        const from = vec2(at.x.sub(root), at.y).toVar()
        const far = length(from).div(long).toVar()
        const bend = curl.mul(pow(far, 1.5)).toVar()
        const across = from.x.mul(cos(bend)).sub(from.y.mul(sin(bend)))
        const left = clamp(float(1.0).sub(far), 0.0, 1.0).toVar()
        const girth = wide.mul(pow(left, 0.75).mul(0.8).add(left.mul(far).mul(1.1)).add(pow(left, 7.0).mul(0.75))).add(0.0001)
        const off = across.div(girth).add(ragged.mul(far.mul(1.5).add(0.2)))
        return float(1.0).sub(off.mul(off)).sub(far.mul(0.42)).sub(step(1.0, far).mul(4.0))
    }

    const [white, bright, warm, shade] = u.colors
    const ember = u.colors[10]!
    /* `x` along the ground, `up` above it. `heat` below 0 is sky; `leg` is 0 at a foot and rises with height. */
    const burn = (x: NF, up: NF, heat: NF, leg: NF): void => {
        const flow = fract(u.phase).mul(knobs.laps).mul(LAP).toVar()
        const salt = size.z
        const grain = knobs.grain
        const room = smoothstep(4.0, 16.0, b.x.mul(u.pixels)).toVar()
        If(kind.x.greaterThan(0.5), () => {
            const at = vec2(x, up).div(b.y).toVar()
            If(length(at).lessThan(1.0), () => {
                const rising = up.mul(grain).sub(flow).toVar()
                const broad = flowNoise(vec2(rising.mul(1.0), x.mul(grain).mul(1.1).add(9.0)), salt).sub(0.5).toVar()
                const fine = flowNoise(vec2(rising.mul(2.0), x.mul(grain).mul(3.0).add(broad.mul(2.0)).add(40.0)), salt.add(1.0)).sub(0.5).toVar()
                const swing = sin(fract(u.phase.mul(size.w)).add(odds.y).mul(2 * Math.PI)).toVar()
                const turn = select(odds.z.lessThan(0.5), float(-1.0), float(1.0)).toVar()
                const curl = turn.mul(mix(0.55, 1.05, odds.w)).add(swing.mul(0.12)).toVar()
                const wide = b.x.div(b.y).toVar()
                // Slow across the flame, because a steep outline breaks off crumbs
                const edge = flowNoise(vec2(rising.mul(1.6), x.mul(grain).mul(0.45).add(70.0)), salt.add(2.0)).sub(0.5)
                const ragged = edge.mul(1.7).add(fine.mul(0.2)).mul(mix(0.45, 1.0, room)).toVar()
                const main = lick(at, float(0.0), float(1.0), wide.mul(0.95), curl, ragged)
                const second = lick(at, turn.mul(wide).mul(-0.55), mix(0.42, 0.68, odds.x).add(swing.mul(0.05)), wide.mul(0.6), curl.mul(-0.8), ragged)
                const third = lick(at, turn.mul(wide).mul(0.75), mix(0.3, 0.46, odds.y).sub(swing.mul(0.05)), wide.mul(0.5), curl.mul(1.2), ragged)
                heat.assign(max(main, max(second, third)))
                leg.assign(at.y.mul(1.3))
                heat.addAssign(fine.mul(0.9).add(broad.mul(0.5)).mul(clamp(at.y, 0.0, 1.0).mul(0.9).add(0.35)).mul(mix(0.5, 1.0, room)).mul(smoothstep(0.1, 0.5, heat)))
            })
        }).Else(() => {
            const aside = x.div(b.x.mul(HOOP_SIDE)).toVar()
            const outside = aside.mul(aside).add(max(up, 0.0).div(b.y.mul(headroom))).toVar()
            If(outside.lessThan(1.15), () => {
                const slow = flowNoise(vec2(up.div(b.y).mul(1.5).add(LAP).sub(flow), x.div(b.x).mul(2.0).add(9.0)), salt).sub(0.5).toVar()
                const thick = knobs.thickness
                const at = vec2(x.add(slow.mul(min(b.x, b.y)).mul(mix(0.12, 0.2, thick))), up.add(slow.mul(b.y).mul(mix(0.1, 0.13, thick)))).toVar()
                const pixel = float(2.0).div(u.pixels).toVar()
                /* `place` runs −1 to 1 from foot to foot */
                const strand = (place: NF, wide: NF, tall: NF, lane: NF, glow: NF): void => {
                    const y = max(at.y, 0.0).div(tall).toVar()
                    const slope = vec2(place.mul(2.0).div(wide), pow(y, 0.3).mul(1.3).div(tall))
                    const off = place.mul(place).add(pow(y, 1.3)).sub(1.0).div(max(length(slope), float(0.6).div(max(wide, tall)))).toVar()
                    const around = atan(y, place).toVar()
                    const foot = pow(clamp(float(1.0).sub(y), 0.0, 1.0), 4.0).toVar()
                    const fine = mix(b.y.mul(0.012).add(0.008), min(b.x, 0.36).mul(0.08).add(0.028), foot)
                    const heavy = mix(min(wide.mul(0.18), tall.mul(0.2)), wide.mul(0.3), foot)
                    const half = max(mix(fine, heavy, thick), pixel.mul(0.72)).toVar()
                    off.addAssign(sin(around.mul(3.0).add(lane.mul(2.4)).add(odds.x.mul(6.0))).mul(half).mul(thick).mul(float(1.0).sub(foot)).mul(0.75))
                    If(abs(off).lessThan(half), () => {
                        const gaps = flowNoise(vec2(around.mul(2.2).add(LAP).sub(flow), lane.mul(3.7).add(60.0).add(off.div(half).mul(thick).mul(1.6))), salt.add(1.0)).sub(0.5)
                        const body = float(1.0).sub(off.mul(off).div(half.mul(half))).toVar()
                        // On a rope the noise fades toward the rim, where a dip cuts the rim loose
                        const lit = mix(body.mul(0.42).add(0.3), body.mul(0.85), thick).add(foot.mul(mix(0.55, 0.3, thick))).mul(glow).add(gaps.mul(mix(mix(1.5, 0.95, thick), 0.5, foot)).mul(mix(0.45, 1.0, room)).mul(mix(1.0, min(body.mul(1.75), 1.0), thick))).toVar()
                        If(lit.greaterThan(heat), () => {
                            heat.assign(lit)
                            leg.assign(y)
                        })
                    })
                }
                const patch = (across: NF, wide: NF): void => {
                    const off = abs(across).sub(wide).div(max(b.x.mul(0.11), pixel.mul(1.7)))
                    const high = up.div(max(b.x.mul(0.07), pixel.mul(1.5)))
                    const glow = float(1.0).sub(off.mul(off)).sub(high.mul(high)).mul(0.5).add(0.85).toVar()
                    If(room.greaterThan(0.25).and(glow.greaterThan(0.85)).and(glow.greaterThan(heat)), () => {
                        heat.assign(glow)
                        leg.assign(0.0)
                    })
                }
                const nudge = (step: number): NF => fract(odds.x.mul(3.0).add(odds.z).add(step * GOLDEN)).sub(0.5)
                If(kind.x.lessThan(-0.5), () => {
                    const spans = floor(odds.w.mul(2.99)).add(4.0).toVar()
                    ;[{ share: 1, slide: 0.0, low: 0.3 }, { share: 0.55, slide: 0.31, low: 0.5 }, { share: 0.38, slide: 0.67, low: 0.35 }].forEach(({ share, slide, low }, k) => {
                        const count = spans.mul(share).mul(mix(1.0, 0.5, thick)).toVar()
                        const cell = at.x.div(b.x).mul(0.5).add(0.5).mul(count).add(slide).toVar()
                        const id = floor(cell).toVar()
                        const middle = id.add(0.5).sub(slide).div(count).mul(2.0).sub(1.0).toVar()
                        const chance = fract(id.mul(GOLDEN).add(odds.y.mul(5.0)).add(k * 0.29)).toVar()
                        If(abs(middle).lessThan(1.0).and(chance.greaterThan(0.14)).and(thick.lessThan(k === 0 ? 2 : 0.5)), () => {
                            const wide = b.x.div(count).toVar()
                            const tall = min(chance.mul(1 - low).add(low).mul(float(1.0).sub(middle.mul(middle).mul(0.6))).mul(b.y), wide.mul(1.7)).toVar()
                            const place = fract(cell).mul(2.0).sub(1.0).sub(chance.sub(0.5).mul(0.5).mul(at.y.div(tall)))
                            strand(place.toVar(), wide, tall, id.add(k * 9), float(1 - k * 0.08))
                        })
                    })
                    const fringe = flowNoise(vec2(up.div(b.y).mul(1.6).add(LAP).sub(flow), x.mul(16.0).add(slow.mul(3.0)).add(120.0)), salt.add(3.0))
                    const end = x.div(b.x).mul(x.div(b.x)).toVar()
                    heat.assign(max(heat, fringe.mul(1.25).sub(up.div(b.y).mul(2.4)).sub(end.mul(end).mul(0.9))))
                }).Else(() => {
                    const many = min(floor(odds.w.mul(2.99)).add(2.0), floor(room.mul(3.0)).add(2.0))
                    const strands = floor(mix(many, floor(odds.w.mul(2.99)).add(1.0), thick).add(0.5)).toVar()
                    const lean = odds.y.sub(0.5).mul(0.36).toVar()
                    for (let k = 0; k < MOST_STRANDS; k += 1) {
                        If(strands.greaterThan(k), () => {
                            const wide = b.x.mul(nudge(k + 3).mul(0.14).add(1 - k * 0.12)).toVar()
                            const tall = b.y.mul(k === 0 ? 1 : nudge(k).mul(0.14).add(1 - k * 0.2)).toVar()
                            const slant = lean.add(nudge(k + 7).mul(0.22)).mul(at.y.div(b.y))
                            strand(at.x.sub(b.x.mul(nudge(k + 5).mul(0.2).add(slant))).div(wide).toVar(), wide, tall, float(k), float(1 - k * 0.07))
                        })
                    }
                })
                If(kind.x.greaterThan(-0.5), () => { patch(x, b.x) })
            })
        })
    }

    material.fragmentNode = Fn(() => {
        const texel = floor(raw.mul(u.frame)).toVar()
        const rank = artRank(u, raw).toVar()
        const heat = float(-1.0).toVar()
        const leg = float(1.0).toVar()
        const { disc, swell } = toDisc(u, texel)
        const x = atan(a.x.mul(disc.y).sub(a.y.mul(disc.x)), dot(a.xy, disc)).toVar()
        const tall = length(vec2(a.x, a.y.mul(discTall(u)))).toVar()
        const far = length(disc).toVar()
        const front = b.z.greaterThan(0.5).toVar()
        // Bulges move a pixel by at most the outline
        const near = far.div(u.outline.add(1.0)).sub(a.z).mul(tall).lessThan(b.y.mul(headroom))
        const above = far.div(max(float(1.0).sub(u.outline), 0.1)).sub(a.z).mul(tall).greaterThan(-ROOT)
        const beside = abs(x).lessThan(select(kind.x.greaterThan(0.5), b.y, b.x.mul(HOOP_SIDE)))
        If(near.and(above).and(beside).and(front.or(far.greaterThan(float(1.0).sub(u.outline)))), () => {
            If(u.outline.greaterThan(0.0), () => { disc.divAssign(swell()) })
            const deep = discDepth(disc).toVar()
            const bared = clamp(knobs.face.sub(deep).div(knobs.face.sub(knobs.rim)), 0.0, 1.0).greaterThanEqual(rank.mul(0.98).add(0.01))
            const up = length(disc).sub(a.z).mul(tall).toVar()
            If(deep.lessThanEqual(RIM_CUT).or(front.and(bared)).and(up.greaterThan(-ROOT)), () => {
                burn(x, up, heat, leg)
                heat.subAssign(smoothstep(0.0, ROOT, up.negate()).mul(3.0))
                heat.mulAssign(kind.y)
            })
        })

        // The outer edge never dithers, because that scatters lone pixels
        If(heat.mul(3.3).lessThan(0.5), () => { Discard() })
        const level = max(floor(heat.mul(3.3).add(0.55).add(rank.sub(0.5).mul(knobs.hatch))), 1.0).toVar()
        const broad = select(kind.x.greaterThan(0.5), 1.0, smoothstep(0.3, 0.8, knobs.thickness)).mul(smoothstep(40.0, 80.0, b.x.mul(u.pixels)))
        const color = vec4(edgeColor(u, knobs.soft, broad, rank, level), 1.0).toVar()
        const put = (least: number, paint: typeof ember): void => { If(level.greaterThanEqual(least), () => { color.assign(paint) }) }
        put(2, ember)
        put(3, warm!)
        put(4, bright!)
        put(5, white!)
        If(leg.add(rank.sub(0.5).mul(0.12)).lessThan(0.26), () => { color.assign(select(level.greaterThanEqual(5.0), white!, select(level.greaterThanEqual(3.0), bright!, shade!))) })
        depth.assign(float(0.8).sub(clamp(heat.mul(0.4), 0.0, 0.6))).toStack()
        return vec4(color.xyz, 1.0)
    })()

    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return {
        mesh,
        write: (sites: readonly Site[], scale: number): void => {
            const shown = sites.slice(0, MOST)
            shown.forEach((site, i) => {
                spots.array.set([...site.at, { flame: 1, arch: 0, arcade: -1 }[site.kind]], i * 4)
                ways.array.set([...alongOf(site.at, site.heading), site.heat], i * 4)
                sizes.array.set([site.half, site.tall, site.salt, Math.max(1, Math.round((1.5 + 2.5 * site.rolls[4]!) / scale))], i * 4)
                rolls.array.set(site.rolls.slice(0, 4), i * 4)
            })
            for (const each of [spots, ways, sizes, rolls]) each.needsUpdate = true
            geometry.instanceCount = shown.length
        },
    }
}
