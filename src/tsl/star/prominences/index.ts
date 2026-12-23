import { BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import {
    Discard, Fn, If, abs, clamp, depth, dot, float, floor, length, max, min, mix, positionGeometry, select, smoothstep, sqrt, uniform, vec2, vec3, vec4,
} from 'three/tsl'
import type { NF, NV2, NV3 } from '../../common'
import { createCards } from './cards'
import { createBursts } from './bursts'
import { LAP, discDepth, edgeColor, facingOf, flat, flowNoise, headOn, levelToArt, placeCorner, read, starToLevel, toDisc } from './parts'
import { createGrowth, ease, eruptionTop, launchTop, rollEruption, thicknessOf, type Eruption, type Growth, type Point, type ProminenceKnobs } from './growth'
import { RIM_CUT, artRank, bulge } from '../shape'
import { KNOT, drawEruption, drawRibbon, type Rope } from './shapes'
import type { StarShared } from '../uniforms'

export const MOST_LAUNCHED = 6
// 36 ribbons of 27 and 13 eruptions of 204 need 3,624
const MOST_PIECES = 4096
// Floats per piece: seven groups of four
const STRIDE = 28
// Keeps a rope's texture clear of the noise's wrap at 0
const LEAD = 2

const createFireKnobs = () => ({
    // Whole laps of plasma per loop
    laps: uniform(1),
    // Noise cells per star radius
    grain: uniform(9),
    // Share of a color step that dithers
    hatch: uniform(0.8),
    // On the disc, 0 at the edge and 1 in the middle: an arch below `rim`, a dark ribbon above `face`
    rim: uniform(0.2),
    face: uniform(0.46),
    // Darkness of the ribbons on the face, 0–1
    ribbon: uniform(1),
    // 0 ends a flare in the deep color, 1 dithers it away through the lighter one
    soft: uniform(0),
    thickness: uniform(0),
    // Art pixels around every patch, for tests that look for a cut edge
    slack: uniform(0),
})
export type FireKnobs = ReturnType<typeof createFireKnobs>

const createRopes = (u: StarShared, knobs: FireKnobs) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3))
    geometry.setIndex([0, 2, 1, 1, 2, 3])
    // Not marked dynamic: three.js uploads a dynamic buffer whole on every draw that adds no range
    const data = new InstancedInterleavedBuffer(new Float32Array(MOST_PIECES * STRIDE), STRIDE)
    ;[
        // Place in the star's frame, and star radii along the rope
        'ropeFrom', 'ropeTo',
        // Half-width and heat at each end
        'ropeEnds',
        // Salt, glow, tear, and 1 to stay lit head-on
        'ropeLook',
        // Unit direction of the rope's ground
        'ropeRoot',
        // Neighbor knots; at a rope's end the end knot repeats, with w 1
        'ropeBefore', 'ropeAfter',
    ].forEach((name, i) => { geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)) })
    geometry.instanceCount = 0

    const project = (at: NV3): NV3 => {
        const level = starToLevel(u, at).toVar()
        // z is above 0 on the near side, which a squash tilts
        return vec3(levelToArt(u, level.xy.mul(bulge(u, level.xy))), starToLevel(u, at.div(vec3(1.0, u.squash.mul(u.squash), 1.0))).z)
    }
    const place = (name: string) => Fn(() => vec4(project(read(name).xyz), read(name).w))()
    // One node each, so the vertex shader finds every place once
    const [from, to, before, after] = [place('ropeFrom'), place('ropeTo'), place('ropeBefore'), place('ropeAfter')]
    const a = flat(from)
    const b = flat(to)
    const end = flat(read('ropeEnds'))
    const look = flat(Fn(() => vec4(read('ropeLook').xyz, headOn(facingOf(u, read('ropeRoot').xyz)).mul(float(1.0).sub(read('ropeLook').w))))())

    // Directions at both ends, shared with the next piece, so pieces meet on one line
    const turns = flat(Fn(() => {
        const unit = (v: NV2): NV2 => v.div(max(length(v), 0.0001))
        return vec4(unit(to.xy.sub(before.xy)), unit(after.xy.sub(from.xy)))
    })())
    const stops = flat(Fn(() => vec4(read('ropeBefore').w, read('ropeAfter').w, read('ropeLook').w, 0.0))())

    const material = new MeshBasicNodeMaterial({ transparent: true })
    const corner = Fn(() => {
        const margin = max(read('ropeEnds').x, read('ropeEnds').y).mul(u.pixels).mul(0.5).add(1.0).toVar()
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
            If(u.outline.greaterThan(0.0), () => { disc.divAssign(swell()) })
            const deep = discDepth(disc).toVar()
            const inside = deep.greaterThan(RIM_CUT).toVar()
            // By the rope's middle; the ground under this pixel slices a wide rope lengthwise
            If(inside.not().or(mix(a.z, b.z, t).greaterThanEqual(0.0)), () => {
                const side = select(way.x.mul(off.y).sub(way.y.mul(off.x)).lessThan(0.0), float(-1.0), float(1.0))
                const across = clamp(away.sub(0.4).div(max(wide.sub(0.4), 0.3)), 0.0, 1.0).mul(side).toVar()
                const along = mix(a.w, b.w, t).mul(knobs.grain).toVar()
                const broad = flowNoise(vec2(along.mul(0.8).add(LEAD), across.mul(0.9).add(9.0)), look.x).sub(0.5).toVar()
                const fine = flowNoise(vec2(along.mul(2.2).add(LEAD), across.mul(2.4).add(broad.mul(2.0)).add(20.0)), look.x.add(1.0)).sub(0.5).toVar()
                const put = (level: NF, least: number, paint: typeof ember): void => { If(level.greaterThanEqual(least), () => { color.assign(paint) }) }

                If(look.y.lessThan(0.5), () => {
                    const strength = select(look.y.greaterThan(0.1), max(knobs.ribbon, 0.6), knobs.ribbon).toVar()
                    const face = smoothstep(knobs.rim, knobs.face, deep).toVar()
                    If(inside.and(face.mul(smoothstep(0.0, 0.12, strength)).greaterThanEqual(rank.mul(0.98).add(0.01))), () => {
                        const lying = across.div(mix(0.55, 1.0, knobs.ribbon)).toVar()
                        const fuel = mix(end.z, end.w, t).toVar()
                        const solid = float(1.0).sub(lying.mul(lying)).add(fine.mul(0.9)).add(broad.mul(0.5)).mul(fuel).add(rank.sub(0.5).mul(0.5).mul(min(fuel.mul(4.0), 1.0))).toVar()
                        If(solid.greaterThanEqual(0.12), () => {
                            const depthOf = floor(strength.mul(2.0).add(3.4)).add(select(solid.greaterThanEqual(0.5), 0.0, -1.0)).toVar()
                            color.assign(warm!)
                            put(depthOf, 3, shade!)
                            put(depthOf, 4, dark!)
                            put(depthOf, 5, vein!)
                            near.assign(solid.mul(0.05))
                        })
                    })
                }).Else(() => {
                    const room = smoothstep(2.0, 6.0, wide).toVar()
                    const rim = mix(0.35, 1.0, across.mul(across)).toVar()
                    const fuel = mix(end.z, end.w, t).toVar()
                    // The noise fades with the rope, or it lights a cold one
                    const lively = min(fuel.mul(4.0), 1.0).toVar()
                    const fray = broad.mul(1.1).add(fine.mul(0.9).mul(room)).mul(mix(0.4, 1.0, room)).mul(rim).toVar()
                    const heat = fuel.mul(float(1.05).sub(across.mul(across))).toVar()
                    heat.subAssign(look.z.mul(rim).mul(float(1.0).sub(broad.mul(1.1)).sub(fine.mul(0.8))))
                    const lump = flowNoise(off.div(max(wide, 1.0)).mul(1.6).add(vec2(LAP, 300.0)), look.x.add(2.0)).sub(0.5)
                    fray.addAssign(lump.mul(1.1).mul(across.mul(across)).mul(smoothstep(5.0, 14.0, wide)))
                    // Brightening noise stops short of the rim, or it lights a line beside the rope
                    heat.addAssign(min(fray, fray.mul(float(1.0).sub(smoothstep(0.75, 1.0, abs(across))))).mul(lively))
                    heat.assign(max(heat, fuel.mul(0.5).mul(float(1.0).sub(across.mul(across).mul(4.0)))))
                    If(inside.and(stops.z.lessThan(0.5)), () => { heat.addAssign(smoothstep(knobs.rim, knobs.face, deep).mul(0.38).mul(fuel)) })
                    heat.subAssign(smoothstep(0.45, 0.95, look.w).mul(1.9))
                    If(heat.mul(3.3).greaterThanEqual(0.5), () => {
                        const level = max(floor(heat.mul(3.3).add(0.5).add(rank.sub(0.5).mul(knobs.hatch))), 1.0).toVar()
                        color.xyz.assign(edgeColor(u, knobs.soft, smoothstep(4.0, 7.0, wide), rank, level))
                        put(level, 2, ember)
                        put(level, 3, warm!)
                        put(level, 4, bright!)
                        put(level, 5, white!)
                        near.assign(clamp(heat.mul(0.4), 0.0, 0.6).add(0.15))
                    })
                })
            })
        })
        If(near.lessThan(0.0), () => { Discard() })
        depth.assign(float(0.9).sub(near)).toStack()
        return vec4(color.xyz, 1.0)
    })()

    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    let count = 0
    return {
        mesh,
        clear: (kept = 0): void => { count = kept },
        add: ({ knots, count: many, root, salt, glow, tear, steady }: Rope): void => {
            // All or nothing, so a full buffer never leaves half an arch
            if (count + many - 1 > MOST_PIECES) return
            const out = data.array
            const last = (many - 1) * KNOT
            let along = 0
            for (let p = 0; p < last; p += KNOT) {
                const q = p + KNOT
                const [dx, dy, dz] = [knots[q]! - knots[p]!, knots[q + 1]! - knots[p + 1]!, knots[q + 2]! - knots[p + 2]!]
                const start = along
                along += Math.sqrt(dx * dx + dy * dy + dz * dz)
                if (knots[p + 3] === 0 && knots[q + 3] === 0) continue
                const at = count * STRIDE
                const o = Math.max(0, p - KNOT)
                const r = Math.min(last, q + KNOT)
                for (let i = 0; i < 3; i += 1) {
                    out[at + i] = knots[p + i]!
                    out[at + 4 + i] = knots[q + i]!
                    out[at + 16 + i] = root[i]!
                    out[at + 20 + i] = knots[o + i]!
                    out[at + 24 + i] = knots[r + i]!
                }
                out[at + 3] = start
                out[at + 7] = along
                out[at + 8] = knots[p + 3]!
                out[at + 9] = knots[q + 3]!
                out[at + 10] = knots[p + 4]!
                out[at + 11] = knots[q + 4]!
                out[at + 12] = salt
                out[at + 13] = glow
                out[at + 14] = tear
                out[at + 15] = steady ? 1 : 0
                out[at + 23] = o === p ? 1 : 0
                out[at + 27] = r === q ? 1 : 0
                count += 1
            }
        },
        send: (first = 0): void => {
            geometry.instanceCount = count
            if (count <= first) return
            // Ranges add up until the next draw, so two calls before one both arrive
            data.addUpdateRange(first * STRIDE, (count - first) * STRIDE)
            data.needsUpdate = true
        },
        pieces: (): number => count,
    }
}
/* 1 for a red or yellow surface, 0 for a blue one */
const warmthOf = (u: StarShared): number => {
    const shade = u.colors[3]!.value
    return ease(-0.15, 0.4, shade.x - shade.z)
}
const lightOf = ({ x, y, z }: { x: number, y: number, z: number }): number => 0.299 * x + 0.587 * y + 0.114 * z

export const createProminences = (u: StarShared) => {
    const knobs = createFireKnobs()
    const cards = createCards(u, knobs)
    const ropes = createRopes(u, knobs)
    const bursts = createBursts(u, knobs)
    let growth: Growth | null = null
    let scale = 1
    let launches = 0
    // The squash the ribbons were laid for: 0 for none, NaN to lay again
    let laid = Number.NaN
    let ribbons = 0
    const launched: (Eruption | null)[] = Array.from({ length: MOST_LAUNCHED }, () => null)

    return {
        /* Draw after the disc, on a target whose depth is cleared each frame. Empty ones stay visible, so their shaders build before the first eruption. */
        meshes: [cards.mesh, ropes.mesh, bursts.mesh],
        knobs,
        write: (next: ProminenceKnobs): void => {
            growth = createGrowth(next)
            laid = Number.NaN
            scale = next.scale
            knobs.thickness.value = thicknessOf(next)
            knobs.grain.value = 11 / Math.pow(scale, 0.62)
            knobs.laps.value = Math.max(1, Math.round(1.6 / scale))
            cards.write(growth.sites, scale)
        },
        /* Aims slot 0–5 at a point on the sphere, in the star's frame; `update` drives its clock */
        launch: (at: Point, slot = launches % MOST_LAUNCHED): number => {
            launches += 1
            launched[slot] = rollEruption(at, (((launches * 0.618) % 1) - 0.5) * 1.6, 9000 + ((launches * 137) % 4000), launchTop(scale))
            return slot
        },
        /* `roll` is 0–1 */
        activeSpot: (roll: number): Point => {
            const spots = growth?.sites ?? []
            const pick = spots[Math.min(spots.length - 1, Math.floor(roll * spots.length))]
            return pick?.at ?? [Math.sin(roll * 6.28), 0, Math.cos(roll * 6.28)]
        },
        /* Every frame. A launched eruption shows while its clock is between 0 and 1, and fades out early as its fade nears 1. */
        update: (phase: number, clocks: readonly number[] = [], fades: readonly number[] = []): void => {
            const squash = u.squash.value
            const warm = warmthOf(u)
            knobs.ribbon.value = (0.14 + 0.86 * warm) * (1 - ease(1.4, 2, scale))
            knobs.soft.value = lightOf(u.colors[11]!.value) < lightOf(u.colors[7]!.value) ? 1 - warm : 0
            const wanted = knobs.ribbon.value > 0 ? squash : 0
            const fresh = laid !== wanted
            ropes.clear(fresh ? 0 : ribbons)
            if (fresh) {
                if (wanted) for (const site of growth?.sites ?? []) drawRibbon(site, squash, ropes.add)
                laid = wanted
                ribbons = ropes.pieces()
            }
            bursts.clear()
            const erupt = (eruption: Eruption, clock: number, fade = 0): void => {
                if (clock <= 0 || clock >= 1 || fade >= 1) return
                drawEruption(eruption, clock, squash, ropes.add, fade)
                bursts.add(eruption, clock, fade)
            }
            // Clicked ones first, because a full buffer turns the last ones away
            launched.forEach((each, i) => { if (each) erupt(each, clocks[i] ?? 0, fades[i]) })
            growth?.erupt(phase - Math.floor(phase), erupt)
            bursts.send()
            ropes.send(fresh ? 0 : ribbons)
        },
        /* Star radii above the edge, at each click's Flare Size */
        launchReach: (clocks: readonly number[]): number =>
            Math.max(0, ...launched.map((each, i) => (each && clocks[i]! > 0 && clocks[i]! < 1 ? eruptionTop(each.top) : 0))),
        /* The same for Fit's zoom, easing to 0 as each one ends */
        launchHold: (clocks: readonly number[], fades: readonly number[] = []): number =>
            Math.max(0, ...launched.map((each, i) => (each && clocks[i]! > 0 ? eruptionTop(each.top) * (1 - Math.max(ease(0.8, 1, clocks[i]!), ease(0.6, 1, fades[i] ?? 0))) : 0))),
        pieces: ropes.pieces,
    }
}
export type Prominences = ReturnType<typeof createProminences>
