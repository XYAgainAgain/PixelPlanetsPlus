import {
    Fn, If, Loop, abs, acos, asin, atan, bool, clamp, cos, dot, exp, float, floor, int, length, log, log2, max, min, mix, pow, select, sin, smoothstep, sqrt, texture, uniform, uniformArray, vec2, vec3, vec4,
} from 'three/tsl'
import { hostColor } from '../light.js'
import { DISK_LOOKS, TALL_LOOKS } from './disks.js'
import { createFlow } from './flow.js'
import { jetLight } from './jets.js'
import { lensColumn, readLens } from './lens.js'
import { HUES, SHADES } from './palette.js'
import { SHADOW } from './table.js'

const TAU = 2 * Math.PI
// Share of a color step that dithers
const DITHER = 0.42
const SPOTS = 4
// Inner edges: up to the first, the ring of light runs along the disk's edge, and from the second on it is a free circle
const [HUGGED, FREE] = [1.8, 2.7]
const FAINT_RING = 0.25
// Art px; a line under 1 has gaps
const LINE = 1.2
// Share of the disk, 0–1, whose gas hides the rest from the side
const RIM = { body: 0.36, stream: 0.2 }
// Reads per half of a tall disk. Unequal halves trade looks as it turns over its pole.
const SLICES = 5
// Half height over radius, and its cap from the side in horizon radii
const [BLADE, MOST_BLADE] = [0.032, 0.31]
const [BODY, MOST_BODY] = [0.05, 0.41]
const DENSITY = 1.5
// The Brightness that leaves a look with a `base` unchanged
const NEUTRAL = 0.8

const zeros = (count, size) => Array.from({ length: count }, () => Array(size).fill(0))

export const createBlackHole = ({ look = null, bend = true, jets = false, behind = null, place = null, only = null }, table, three) => {
    const { Vector2, Vector3, Vector4 } = three
    const u = {
        seed: uniform(1, 'uint'),
        texel: uniform(0.05),
        ahead: uniform(new Vector3(1, 0, 0)),
        across: uniform(new Vector3(0, 0, -1)),
        pole: uniform(new Vector3(0, 1, 0)),
        spin: uniform(1),
        phase: uniform(0),
        ages: uniform(new Vector4(0.2, 0.7, 0, 0)),
        weights: uniform(new Vector2(0, 1)),
        orbit: uniform(1),
        shear: uniform(1.5),
        twist: uniform(0),
        steep: uniform(0.25),
        edgeOn: uniform(0),
        rim: uniform(0),
        tint: uniform(0.4),
        inner: uniform(3),
        reach: uniform(1.3),
        brightness: uniform(0.6),
        contrast: uniform(1),
        falloff: uniform(0.5),
        beaming: uniform(0.5),
        ring: uniform(0.6),
        glow: uniform(0.4),
        heat: uniform(new Vector3(0.9, 0.1, 1)),
        ringColor: uniform(new Vector3(1, 1, 1)),
        arms: uniform(2),
        pitch: uniform(0.6),
        armPhase: uniform(0),
        jet: uniform(new Vector4(24, 0.5, 0.3, 0.024)),
        knots: uniform(0),
        jetFlow: uniform(0),
        jetLight: uniform(0.6),
        spots: Array.from({ length: SPOTS }, () => uniform(new Vector4())),
        disk: uniformArray(zeros(HUES * SHADES, 3).map((v) => new Vector3(...v)), 'vec3'),
        jetRamp: uniformArray(zeros(SHADES, 3).map((v) => new Vector3(...v)), 'vec3'),
    }
    const flow = createFlow(u)
    const matter = look && DISK_LOOKS[look](flow)
    const tall = bend && TALL_LOOKS.has(look)
    const lens = bend || behind ? texture(table) : null

    const color = Fn(([cell, rank]) => {
        const at = cell.add(0.5).mul(u.texel).toVar()
        const b = max(length(at), 0.0001).toVar()
        const out = at.div(b).toVar()
        if (only === 'shadow') return vec4(vec3(0.0), b.lessThan(SHADOW).select(float(1.0), float(0.0)))
        const drew = only ? float(0.0).toVar() : null
        const nudge = rank.sub(0.5).mul(DITHER).toVar()
        const shadeOf = (light) => floor(light.mul(SHADES).add(nudge))

        const slope = out.x.mul(u.pole.x).add(out.y.mul(u.pole.y)).toVar()
        const across = abs(slope).add(0.00001).toVar()
        const steep = u.steep
        const spread = sqrt(slope.mul(slope).add(steep.mul(steep))).add(0.00001).toVar()
        const outer = u.inner.mul(exp(u.reach)).toVar()
        const nearHalf = slope.mul(u.pole.z).lessThan(0.0).toVar()
        /* Angles along a light path where it meets the disk's plane: the near half at `lead`, the other at `tail`. Nothing below may depend on which comes first. */
        const lead = atan(steep, across).mul(select(nearHalf, 1.0, -1.0)).toVar()
        const tail = lead.add(Math.PI).toVar()
        const readAt = (column, angle) => {
            const over = angle.greaterThan(Math.PI).toVar()
            const seen = readLens(lens, column, select(over, angle.sub(Math.PI), angle))
            return select(over, seen.y, seen.x)
        }
        // Closer than this the table is too coarse, and light falls in before it bends
        const columnAt = (d) => (bend ? lensColumn(max(d, 0.15)).toVar() : null)
        const column = columnAt(b)
        /* Far away once the path has left; `c` is the column of `d` */
        const radiusAt = (d, angle, c = column) => d.div(max(bend ? readAt(c, angle) : sin(angle), 0.0001))
        // Near edge-on, the near half keeps this height, so it never thins to nothing
        const least = u.texel.mul(1.3).div(outer)
        const blade = u.edgeOn.mul(max(min(float(MOST_BLADE).div(outer), BLADE), least)).toVar()
        const rise = tall ? max(min(float(MOST_BODY).div(outer), BODY), least).toVar() : null
        // 1 where the far half meets the near one, and both must show the same
        const meets = smoothstep(0.5 * Math.PI, 0.75 * Math.PI, tail).oneMinus().toVar()
        const dark = b.lessThan(SHADOW).toVar()
        const hug = bend && look ? smoothstep(HUGGED, FREE, u.inner).oneMinus().toVar() : null

        // Exact for a Kepler orbit: light keeps its turn about the pole all along its path
        const turning = at.y.mul(u.pole.x).sub(at.x.mul(u.pole.y)).mul(u.spin).toVar()
        const shift = (r) => clamp(log2(max(turning.mul(sqrt(float(0.5).div(r.mul(r).mul(r)))).oneMinus(), 0.05)).negate(), -1.0, 1.0)
        const drop = (share) => max(share, 0.0001).pow(u.heat.z)
        const paint = (light, heat) => u.disk.element(int(clamp(shadeOf(light), 0.0, SHADES - 1)).mul(HUES).add(int(clamp(floor(heat.mul(HUES).add(nudge)), 0.0, HUES - 1))))

        const rgb = vec3(0.0).toVar()
        const cover = float(0.0).toVar()
        const depth = float(-10000.0).toVar()
        const beyond = place ? float(0.0).toVar() : null
        // Slivers seen through the near half's gaps read as dirt, so what lies behind shows only past the thin outer rim
        const past = bool(true).toVar()
        const nearCover = float(0.0).toVar()
        if (matter) flow.start()
        const bright = (c) => dot(c, vec3(0.3, 0.59, 0.11))
        const gasLight = behind ? float(1.0).toVar() : null

        if (matter) {
            /* squeeze: e-folds of radius in one art pixel. thin: light lost to gaps along the path. */
            const put = (r, angle, lean, squeeze, thin) => {
                // Never quite 0, because Metal's atan turns −0 half around
                const facing = vec3(out.mul(sin(angle).add(0.000001)), cos(angle)).toVar()
                const folds = log(r.div(u.inner)).toVar()
                const rate = u.orbit.mul(exp(folds.mul(u.shear).negate())).toVar()
                const flat = facing.z.div(max(lean, 0.001))
                // An image this far around the hole is too thin to draw, and the ring stands for it
                const late = smoothstep(1.2 * Math.PI, 1.45 * Math.PI, angle).toVar()
                const place = {
                    folds, rate,
                    open: u.edgeOn.mul(smoothstep(-0.45, 0.3, facing.z)).oneMinus(),
                    direct: smoothstep(1.03 * Math.PI, 1.18 * Math.PI, angle).oneMinus(),
                    turn: atan(facing.dot(u.across), facing.dot(u.ahead)).div(TAU).mul(u.spin).add(1.0).toVar(),
                    share: folds.div(u.reach).toVar(),
                    wind: rate.mul(u.shear),
                    texel: max(u.texel.div(r).mul(sqrt(min(flat.mul(flat), 12.0).add(1.0))), squeeze).toVar(),
                }
                const { light, heat, keep = float(0.0), base = null } = matter(place, u)
                // Full beaming on the rim makes a bright spot from the side
                const calm = u.rim.mul(smoothstep(0.0, 0.5, facing.z)).toVar()
                const beam = shift(r).mul(u.beaming).mul(calm.mul(0.65).oneMinus()).toVar()
                const lip = tall ? float(0.0) : smoothstep(0.0, 0.07, place.share.add(light.mul(0.07))).oneMinus().mul(smoothstep(0.3, 0.9, u.edgeOn).mul(smoothstep(0.0, 0.4, facing.z)).oneMinus()).mul(1.3)
                const rim = smoothstep(0.62, 1.0, place.share).mul(keep.oneMinus()).mul(1.15)
                const even = base ? base.light.add(u.brightness).sub(NEUTRAL) : u.brightness.sub(drop(place.share).mul(u.falloff)).sub(rim)
                const hue = base ? base.heat : mix(u.heat.x, u.heat.y, drop(place.share))
                const arch = smoothstep(1.02 * Math.PI, 1.09 * Math.PI, angle).oneMinus().toVar()
                const faint = smoothstep(mix(0.055, 0.25, arch), mix(0.13, 0.7, arch), squeeze.div(u.reach)).add(late).mul(2.2)
                const lit = even.add(beam.mul(0.62)).add(light).sub(lip).sub(thin).sub(faint).add(calm.mul(tall ? 0.0 : 0.2)).toVar()
                // From the side some gas is always in the way, so the blade has no gaps over the shadow
                lit.assign(max(lit, calm.mul(0.6).sub(0.4).sub(smoothstep(SHADOW * 0.97, SHADOW * 1.15, b)).sub(smoothstep(0.5, 0.75, place.share.sub(smoothstep(0.0, 0.07, steep).oneMinus().mul(0.25))))))
                // At the rim, the darkest shade cuts a black edge into the sky
                If(shadeOf(lit).greaterThanEqual(select(place.share.greaterThan(0.66).or(faint.add(thin).greaterThan(0.1)), 1.0, 0.0)), () => {
                    rgb.assign(paint(lit, hue.add(beam.mul(u.tint)).add(heat)))
                    cover.assign(1.0)
                    depth.assign(r.mul(facing.z))
                    if (beyond) beyond.assign(max(angle.div(Math.PI).sub(1.0), 0.0))
                    if (behind) gasLight.assign(bright(rgb))
                })
            }
            /* From the side the cool rim hides the hot middle. x and y: the share and the angle that show. z: 1 at the top of the rim, which hot gas lights from behind. */
            const behindRim = (share, angle, tallest) => {
                const upright = select(u.pole.z.lessThan(0.0), -1.0, 1.0)
                const level = clamp(slope.mul(upright).mul(b).div(outer).add(steep).div(max(tallest, 0.0001)), -1.0, 1.0).toVar()
                const rim = float(RIM[look] ?? 0.24).add(min(level, 0.0).mul(min(steep.mul(8.0), 1.0)).mul(0.1)).mul(u.rim).toVar()
                const aside = abs(at.x.mul(u.pole.y).sub(at.y.mul(u.pole.x))).div(outer)
                const glow = smoothstep(0.0, 0.8, level).mul(min(steep.mul(12.0), 1.0)).mul(u.rim).mul(smoothstep(0.12, 0.5, aside).oneMinus()).toVar()
                const [out2, rim2] = [max(share, 0.0).mul(max(share, 0.0)).toVar(), rim.mul(rim).toVar()]
                const far = sqrt(sqrt(out2.mul(out2).add(rim2.mul(rim2)))).toVar()
                const shown = mix(far, min(far, 0.5), glow).toVar()
                return vec3(mix(share, shown, smoothstep(0.0, 0.1, u.rim)), mix(angle, asin(min(b.div(u.inner.mul(exp(min(shown, 1.0).mul(u.reach)))), 1.0)), u.rim), glow)
            }
            const squeezeAt = (r, angle) => abs(log(radiusAt(b.add(u.texel), angle, columnAt(b.add(u.texel))).div(r)))
            if (tall) {
                /* Gas in a wedge that grows with radius. The reads find where it glows most, and the noise is read only there. */
                const half = asin(min(rise.div(spread), 1.0)).toVar()
                const [lift, thick] = [spread.div(rise).toVar(), float(DENSITY).div(b.mul(rise)).toVar()]
                // A path passes closer to the hole than it aims, by less than this
                If(b.lessThan(outer.add(1.0)), () => { Loop({ start: int(0), end: int(2), type: 'int', condition: '<', name: 'visit' }, ({ visit }) => {
                    const first = visit.equal(int(0)).toVar()
                    const middle = select(first, lead, tail).toVar()
                    const from = max(middle.sub(half), 0.0).toVar()
                    const to = middle.add(half).toVar()
                    const reached = to.greaterThan(from).and(cover.lessThan(0.5)).and(past).and(from.lessThan(1.45 * Math.PI)).toVar()
                    If(reached, () => { reached.assign(radiusAt(b, clamp(float(Math.PI / 2), from, max(from, to))).lessThan(outer.mul(1.08))) })
                    If(reached, () => {
                        const stride = to.sub(from).div(SLICES).toVar()
                        const clear = float(1.0).toVar()
                        const mean = vec3(0.0).toVar()
                        Loop({ start: int(0), end: int(SLICES), type: 'int', condition: '<', name: 'slice' }, ({ slice }) => {
                            const angle = from.add(stride.mul(float(slice).add(0.5))).toVar()
                            const r = b.div(max(readAt(column, angle), 0.0001)).toVar()
                            If(r.greaterThan(u.inner).and(r.lessThan(outer)), () => {
                                const share = log(r.div(u.inner)).div(u.reach).toVar()
                                const high = sin(middle.sub(angle)).mul(lift).div(smoothstep(0.55, 1.08, share).oneMinus()).toVar()
                                const dense = max(high.mul(high).oneMinus(), 0.0).mul(smoothstep(0.0, 0.08, share)).mul(smoothstep(0.58, 1.0, share).oneMinus())
                                const kept = exp(dense.mul(r).mul(thick).mul(stride).negate()).toVar()
                                const glow = share.oneMinus().toVar()
                                mean.addAssign(vec3(share, angle, 1.0).mul(clear.mul(kept.oneMinus())).mul(glow.mul(glow).add(0.04)))
                                clear.mulAssign(kept)
                            })
                        })
                        mean.divAssign(max(mean.z, 0.0001))
                        const lifted = float(0.0).toVar()
                        // Edge-on, every height shows the same place, so the gas takes the layers of a thin disk as tall as this one
                        const flat = u.edgeOn.mul(select(first, 1.0, meets)).toVar()
                        If(flat.greaterThan(0.0), () => {
                            const rest = max(rise.sub(steep), 0.0).toVar()
                            const over = nearHalf.or(first.not()).toVar()
                            const lean = atan(select(over, steep.add(rise), rest), across)
                            const angle = select(first, lean, float(Math.PI).sub(lean)).toVar()
                            const layer = log(min(radiusAt(b, angle), outer).div(u.inner)).div(u.reach).toVar()
                            mean.x.assign(mix(mean.x, clamp(layer, 0.04, select(over, 0.9, rest.div(rise).mul(0.6).add(0.3))), flat))
                            mean.y.assign(mix(mean.y, angle, flat))
                            mean.assign(mix(vec3(mean.xy, 0.0), behindRim(mean.x, mean.y, rise), select(first, 1.0, meets)))
                            lifted.assign(mean.z)
                            // A path that aims at the hole passes the gas between two reads
                            const top = steep.sub(rise.mul(0.55)).toVar()
                            const under = atan(max(top, 0.0), across)
                            If(top.lessThanEqual(0.0).or(radiusAt(b, select(first, under, float(Math.PI).sub(under))).greaterThan(u.inner)), () => {
                                clear.mulAssign(flat.mul(smoothstep(0.3, 0.7, layer).oneMinus()).oneMinus())
                            })
                        })
                        If(first, () => { past.assign(clear.greaterThan(u.edgeOn.mul(-0.15).add(0.55))) })
                        const seen = clear.oneMinus().toVar()
                        If(seen.greaterThan(0.03), () => {
                            If(first.and(mean.x.greaterThan(0.8)), () => { past.assign(bool(true)) })
                            const r = u.inner.mul(exp(mean.x.mul(u.reach))).toVar()
                            const squeeze = float(0.0).toVar()
                            If(mean.y.greaterThan(0.94 * Math.PI), () => { squeeze.assign(squeezeAt(radiusAt(b, mean.y), mean.y)) })
                            put(r, mean.y, max(steep, rise), squeeze, clear.mul(clear).mul(0.85).mul(lifted.oneMinus()))
                        })
                    })
                    If(first, () => { nearCover.assign(cover) })
                }) })
            } else {
                const lean = select(nearHalf, steep.add(blade), max(blade.sub(steep), 0.0)).toVar()
                const angle = atan(lean, across).toVar()
                const r = radiusAt(b, angle).toVar()
                const wall = r.lessThan(u.inner).and(lean.greaterThan(0.0)).and(blade.greaterThan(0.0)).toVar()
                If(wall, () => {
                    const top = steep.sub(blade).toVar()
                    wall.assign(top.lessThanEqual(0.0).or(radiusAt(b, atan(max(top, 0.0), across)).greaterThan(u.inner)))
                    // Mirrored, so the wall's pattern meets the gas beside it
                    If(wall, () => { r.assign(u.inner.mul(min(u.inner.div(max(r, 0.001)), 1.6))) })
                })
                If(wall.or(r.greaterThan(u.inner)).and(r.lessThan(outer)).and(lean.greaterThan(0.0)), () => {
                    const share = log(r.div(u.inner)).div(u.reach).toVar()
                    past.assign(share.greaterThan(u.rim.oneMinus().mul(0.7)).or(share.lessThan(u.edgeOn.oneMinus().mul(0.05))))
                    const seen = behindRim(share, angle, blade).toVar()
                    put(u.inner.mul(exp(seen.x.mul(u.reach))), seen.y, lean, float(0.0), float(0.0))
                })
                nearCover.assign(cover)
                const real = bend ? tail.lessThan(1.45 * Math.PI) : tail.lessThan(Math.PI).and(dark.not())
                const r2 = float(0.0).toVar()
                If(real.and(cover.lessThan(0.5)).and(past), () => { r2.assign(radiusAt(b, tail)) })
                If(r2.greaterThan(u.inner).and(r2.lessThan(outer)), () => {
                    const place = vec2(log(r2.div(u.inner)).div(u.reach), tail).toVar()
                    If(u.rim.mul(meets).greaterThan(0.0), () => { place.assign(mix(place, behindRim(place.x, tail, blade).xy, meets)) })
                    put(u.inner.mul(exp(place.x.mul(u.reach))), place.y, mix(steep, steep.add(blade), meets), bend ? squeezeAt(r2, tail).mul(smoothstep(0.8 * Math.PI, 0.94 * Math.PI, tail)) : float(0.0), float(0.0))
                })
            }
        }

        // No dither: it breaks the line
        const wide = max(u.ring.mul(0.055), u.texel.mul(LINE)).toVar()
        const glowing = u.ring.greaterThan(0.0)
        const ringLight = u.ringColor.mul(floor(clamp(u.ring.mul(0.6).add(0.5).add(matter ? shift(float(3.0)).mul(u.beaming).mul(0.45) : 0.0), 0.3, 1.0).mul(6.0).add(0.5)).div(6.0)).toVar()
        const ringFade = smoothstep(0.0, FAINT_RING, u.ring).toVar()
        const drawRing = (share, solid) => {
            rgb.assign(mix(rgb, ringLight, share.mul(ringFade)))
            cover.addAssign(cover.oneMinus().mul(solid.mul(ringFade)))
            depth.assign(max(depth, 0.0))
            if (beyond) beyond.assign(0.0)
            if (behind) gasLight.assign(1.0)
            if (only === 'ring') drew.assign(1.0)
        }
        const circle = glowing.and(past).and(nearCover.lessThan(0.5)).and(b.greaterThanEqual(SHADOW)).and(b.lessThan(wide.add(SHADOW))).toVar()
        if (!hug) If(circle, () => { drawRing(float(1.0), float(1.0)) })
        else {
            const loose = hug.oneMinus().toVar()
            // Farther out than this, no path gets in to the inner edge
            If(hug.greaterThan(0.0).and(b.lessThan(u.inner.div(sqrt(max(float(1.0).sub(float(1.0).div(u.inner)), 0.2))).add(u.texel.mul(2.0)))), () => {
                const lift = (tall ? rise.mul(0.55) : blade).toVar()
                /* x: 1 where a path falls in past the disk. y: 1 on the near half by its inner edge, 2 on the rest of it, 3 just inside it. z: where the path meets the far half. */
                const look2 = (p) => {
                    const d = max(length(p), 0.0001).toVar()
                    const c = columnAt(d)
                    const lean = p.x.mul(u.pole.x).add(p.y.mul(u.pole.y)).div(d).toVar()
                    const near = lean.mul(u.pole.z).lessThan(0.0).toVar()
                    const side = abs(lean).add(0.00001).toVar()
                    const bottom = select(near, steep.add(lift), max(lift.sub(steep), 0.0)).toVar()
                    const r = radiusAt(d, atan(bottom, side), c).toVar()
                    const top = steep.sub(lift).toVar()
                    const wall = r.lessThan(u.inner).and(top.lessThanEqual(0.0).or(radiusAt(d, atan(max(top, 0.0), side), c).greaterThanEqual(u.inner)))
                    const on = bottom.greaterThan(0.0).and(r.lessThan(u.inner.mul(exp(u.reach.mul(0.8))))).and(r.greaterThanEqual(u.inner).or(wall)).toVar()
                    const beyond = radiusAt(d, atan(steep, side).mul(select(near, 1.0, -1.0)).add(Math.PI), c)
                    const open = on.not().and(beyond.lessThan(u.inner)).toVar()
                    return vec3(select(open, 1.0, 0.0), select(on, select(r.lessThan(u.inner.mul(1.5)), 1.0, 2.0), select(open.and(select(near, r.lessThan(u.inner), steep.greaterThan(lift))), 3.0, 0.0)), beyond)
                }
                const here = look2(at).toVar()
                if (tall) If(here.x.greaterThan(0.5).and(here.y.greaterThan(2.5)).and(rank.lessThan(hug)), () => {
                    // Thin gas past the line makes it float inside the disk
                    rgb.assign(vec3(0.0))
                    cover.assign(0.0)
                    depth.assign(-10000.0)
                })
                If(here.x.greaterThan(0.5), () => { loose.assign(smoothstep(HUGGED, HUGGED + 0.3, u.inner)) })
                If(glowing.and(here.x.lessThan(0.5)).and(here.y.lessThan(1.5)).and(here.y.greaterThan(0.5).or(here.z.lessThan(u.inner.mul(1.7)))), () => {
                    // The four neighbors: one step across the edge leaves gaps wherever its direction is wrong
                    const [side, up] = [vec2(u.texel, 0.0), vec2(0.0, u.texel)]
                    const most = max(max(look2(at.sub(side)).x, look2(at.add(side)).x), max(look2(at.sub(up)).x, look2(at.add(up)).x))
                    If(most.greaterThan(0.5).and(here.y.greaterThan(0.5).or(nearCover.lessThan(0.5))), () => {
                        // Near edge-on, this edge turns into the top of the blade, which has no line
                        drawRing(select(here.y.greaterThan(0.5), smoothstep(lift, lift.mul(2.0).add(0.0001), steep), 1.0).mul(hug), hug)
                    })
                })
            })
            If(circle.and(loose.greaterThan(0.0)), () => { drawRing(loose, loose) })
        }
        if (only === 'disk') drew.assign(dark.and(cover.lessThan(0.5)).select(float(0.0), float(1.0)))
        If(dark.and(cover.lessThan(0.5)), () => {
            cover.assign(1.0)
            // A jet in the screen's plane crosses the shadow, and one that leans away goes behind it
            depth.assign(mix(0.3, -0.35, u.edgeOn))
            if (beyond) beyond.assign(0.0)
        })

        const nearest = place ? select(cover.greaterThan(0.5), depth, float(-10000.0)).toVar() : null
        const open = cover.lessThan(1.0).select(float(1.0), float(0.0)).toVar()
        const veil = cover.oneMinus().toVar()
        if (behind) {
            const dim = cover.greaterThan(0.5).and(dark.not()).and(gasLight.lessThan(0.5)).toVar()
            veil.assign(dim.select(float(1.0), cover.oneMinus()))
            If(veil.greaterThan(0.0), () => {
                const sky = behind({ cell, b, out, lens, u })
                // Gas darker than the sky lets it through, so a disk never ends in a dark edge
                const kept = smoothstep(0.6, 1.1, gasLight.div(max(sky.brightness, 0.001)))
                If(dim.not().or(sky.rank.greaterThan(kept)), () => {
                    rgb.assign(rgb.mul(dim.select(float(0.0), float(1.0))).add(sky.color.mul(veil)))
                    open.assign(1.0)
                    cover.assign(1.0)
                    depth.assign(-10000.0)
                })
            })
        }
        if (matter && only !== 'ring') {
            If(open.greaterThan(0.5), () => {
                // The offsets are for a pole that points at the viewer
                const lean = vec2(u.pole.x, u.pole.y.add(0.0001)).div(max(length(vec2(u.pole.x, u.pole.y.add(0.0001))), 0.00001)).toVar()
                const high = dot(at, lean), wide = dot(at, vec2(lean.y, lean.x.negate()))
                const away = length(vec2(wide, high.div(steep.mul(0.45).add(0.55)))).div(outer).toVar()
                const haze = floor(max(float(1.15).sub(away), 0.0001).pow(1.6).mul(u.glow).mul(5.0).add(nudge)).clamp(0.0, 5.0).mul(0.075).toVar()
                haze.mulAssign(veil)
                if (behind) rgb.mulAssign(haze.oneMinus())
                else cover.addAssign(haze)
                rgb.addAssign(u.disk.element(HUES * 4 + 2).mul(haze))
            })
        }
        if (jets) {
            // Light adds up, so the order of the two doesn't matter
            for (const [axis, up] of [[u.pole, true], [u.pole.negate(), false]]) {
                const jet = jetLight(at, axis, up, depth, u).toVar()
                const level = min(shadeOf(jet.x), SHADES - 1).toVar()
                If(level.greaterThanEqual(0.0), () => {
                    if (only === 'jets') drew.assign(1.0)
                    rgb.assign(rgb.add(u.jetRamp.element(int(level)).mul(rgb.oneMinus())))
                    cover.assign(1.0)
                    if (nearest) If(level.greaterThan(1.5), () => {
                        nearest.assign(max(select(beyond.greaterThan(0.0), float(-10000.0), nearest), jet.y.mul(axis.z)))
                        beyond.assign(0.0)
                    })
                })
            }
        }
        if (place) place(nearest, beyond)
        if (only) cover.mulAssign(drew)
        return vec4(hostColor(rgb.div(max(cover, 0.001))), cover)
    })
    return { uniforms: u, color }
}
