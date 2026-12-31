import { If, abs, atan, clamp, dot, float, floor, fract, length, max, min, mix, round, select, sin, smoothstep, sqrt, step, uint, vec2, vec3, vec4 } from 'three/tsl'
import { hashCell, solidNoise } from '../../star/noise'
import { ease } from '../../star/prominences/growth'
import { flat } from '../../star/prominences/parts'
import type { NF, NV2, NV4 } from '../../common'
import type { NovaLook } from '../contract'
import { HEAT, stepped } from '../paint'

const TURN = Math.PI * 2
/* A pixel reads the outer belt's wedge past `split`, else the inner's. Lengths are shares of the shell's radius. */
const BELTS = [
    { split: 0.6, outer: { count: 96, from: 0.8, to: 1, head: 0.016, tail: 0.16 }, inner: { count: 40, from: 0.32, to: 0.58, head: 0.021, tail: 0.15 } },
    { split: 0.42, outer: { count: 76, from: 0.66, to: 0.96, head: 0.02, tail: 0.2 }, inner: { count: 19, from: 0.16, to: 0.4, head: 0.02, tail: 0.13 } },
] as const

const [WHITE, BRIGHT, INNER, MIDDLE, OUTER] = HEAT as [number, number, number, number, number]
/* Seed-roll cutoffs: dwarf's colors, mixed, donor's. A red donor hides red knots, so it gets fewer. */
const ODDS = { red: [0.5, 0.7], other: [0.35, 0.5] } as const

// Shell radii that a knot's head may reach
const PAST = 1.06
/* In shares of `reach` */
const shellAt = (age: number, star: number): number => {
    const left = 1 - Math.min(1, Math.max(0, (age - 0.1) / 0.9))
    return star * 0.96 * left ** 3 + 0.96 * (1 - left ** 3)
}

export default {
    reach: 0.92,
    flash: (age) => ease(0, 0.15, age) * (1 - ease(0.22, 0.6, age)),
    shell: shellAt,
    edge: (age, star) => shellAt(age, star) * (PAST + 0.01),
    paint: ({ at, rank }, { age, star, salt, pixels, turn, tilt, colors, donor }, front) => {
        const seed = uint(salt)
        const shape = hashCell(vec3(71, 5, 9), seed) as NV4
        const pole = turn[2]
        const flatness = length(pole.xy)
        // The way the shell is squeezed, which means nothing from right over the pole
        const short = select(flatness.greaterThan(0.01), pole.xy.div(max(flatness, 0.01)), vec2(1.0, 0.0))
        const left = float(1.0).sub(clamp(age.sub(0.1).div(0.9), 0.0, 1.0))
        const squeezed = mix(1.0, mix(0.64, 0.92, shape.y), smoothstep(0.12, 0.4, age))
        const squash = sqrt(squeezed.mul(squeezed).mul(flatness.mul(flatness)).add(float(1.0).sub(flatness.mul(flatness))))
        // Constant over the picture, so flat() leaves them to the vertex stage
        const form = flat(vec4(short.y, short.x.negate(), squash, mix(star.mul(0.96), 0.96, float(1.0).sub(left.mul(left).mul(left))))).toVar()
        const bias = flat((hashCell(vec3(23, 8, 4), seed) as NV4).mul(2.0).sub(1.0)).toVar()
        const across = vec2(form.y.negate(), form.x).toVar()
        const squeeze = (p: NV2, by: NF): NV2 => p.add(across.mul(dot(p, across).mul(by.sub(1.0))))
        const shell = form.w
        const clock = flat(vec4(max(age.sub(0.17), 0.0), smoothstep(0.1, 0.24, age), smoothstep(0.88, 0.985, age).mul(0.22), 0.0)).toVar()
        const [cooled, torn, ending] = [clock.x, clock.y, clock.z]

        const red = donor[MIDDLE]!.x.greaterThan(donor[MIDDLE]!.z.mul(1.3))
        const pick = (dwarf: number, mixed: NV4, late: number): NV4 => flat(shape.z.lessThan(red.select(ODDS.red[0], ODDS.other[0])).select(
            colors[dwarf]!, shape.z.lessThan(red.select(ODDS.red[1], ODDS.other[1])).select(mixed, donor[late]!),
        ) as unknown as NV4)
        const cooling = [pick(INNER, colors[INNER]!, INNER), pick(MIDDLE, colors[MIDDLE]!, MIDDLE), pick(OUTER, donor[MIDDLE]!, OUTER)]

        const heat = float(-1.0).toVar()
        const ball = squeeze(at, float(1.0).div(form.z)).div(shell).toVar()
        const inside = length(ball).toVar()
        If(inside.lessThan(PAST), () => {
            const around = fract(atan(ball.y, ball.x.add(1e-5)).div(TURN).sub(tilt)).toVar()
            // The middle cell has no direction; this matches `around` there
            const ray = select(inside.greaterThan(0.0001), ball.div(max(inside, 0.0001)), vec2(1.0, 0.0)).toVar()
            const wide = shell.mul(pixels).toVar()
            const candidates = BELTS.map(({ split, outer, inner }, i) => {
                const beyond = step(split, inside).toVar()
                const count = mix(inner.count, outer.count, beyond).toVar()
                const [near, away] = [inner, outer].map(({ from, to, head, tail }) => vec4(from, to, head, tail))
                const belt = mix(near!, away!, beyond).toVar()
                // Keeps rounding from opening one wedge too many
                const cell = min(floor(around.mul(count)), count.sub(1.0)).toVar()
                const h = hashCell(vec3(cell, beyond.add(i * 2), front ? 1 : 0), seed).toVar()
                const aside = cell.add(0.5).add(h.x.sub(0.5).mul(0.36)).div(count).sub(around).mul(TURN).toVar()
                // x: radians off the ray. y, z: place and head, in shell radii. w: tail, as a share of y.
                const knot = vec4(aside, mix(belt.x, belt.y, h.y), belt.z.mul(mix(0.6, 1.4, fract(h.x.mul(32.0)))), belt.w.mul(mix(0.5, 1.2, h.z))).toVar()
                const down = knot.y.sub(inside).toVar()
                const along = clamp(down.div(knot.w.mul(knot.y)), 0.0, 1.0).toVar()
                const miss = length(vec2(down.sub(along.mul(knot.w).mul(knot.y)), aside.mul(inside))).div(max(knot.z.mul(along.mul(0.75).oneMinus()), float(0.55).div(wide)))
                return { knot, h, miss }
            })
            // The full math runs once, for the knot that fits this pixel better
            const [one, two] = candidates as [typeof candidates[0], typeof candidates[0]]
            const first = one.miss.lessThan(two.miss).toVar()
            const knot = first.select(one.knot, two.knot).toVar()
            const h = first.select(one.h, two.h).toVar()
            const far = knot.y
            // Short Taylor series do: the knot is a fraction of a radian from the pixel
            const square = knot.x.mul(knot.x).toVar()
            const out = ray.mul(square.mul(0.5).oneMinus().add(square.mul(square).div(24.0))).add(vec2(ray.y.negate(), ray.x).mul(knot.x.mul(square.div(6.0).oneMinus()))).toVar()
            const spot = vec3(out.mul(far), sqrt(max(float(1.0).sub(far.mul(far)), 0.0)).mul(front ? 1 : -1)).toVar()
            const there = vec3(dot(spot, turn[0]), dot(spot, turn[1]), dot(spot, turn[2])).toVar()
            const crowd = dot(there, bias.xyz).add(dot(there, bias.zxy).mul(dot(there, bias.yzx)).mul(1.6))
            const rich = smoothstep(-0.75, 0.3, crowd).toVar()
            const life = mix(0.36, 0.86, h.z.mul(h.z)).mul(mix(0.5, 1.0, rich))
            const place = squeeze(out.mul(far.mul(wide)), form.z).toVar()
            const long = max(length(place), 0.001).toVar()
            const back = place.div(long).negate().toVar()
            // One art pixel at a time along the ray: x and y rounded apart would make a slow knot zigzag
            const stride = max(abs(back.x), abs(back.y)).toVar()
            const tip = round(long.mul(stride)).div(stride).toVar()
            const gap = at.mul(pixels).add(back.mul(tip)).toVar()
            const size = max(wide.mul(knot.z).mul(mix(0.6, 1.0, rich)), 0.6).toVar()
            // From the snapped head, or the tail's end would creep back between steps
            const reach = max(tip.mul(knot.w).mul(torn), 0.01).toVar()
            const along = clamp(dot(gap, back).div(reach), 0.0, 1.0).toVar()
            const ragged = abs(fract(along.mul(1.75).add(h.x.mul(32.0))).sub(0.5)).mul(4.0).sub(1.0).mul(along).mul(smoothstep(1.5, 3.0, size)).mul(0.45).add(1.0)
            const off = length(gap.sub(back.mul(along.mul(reach)))).div(max(size.mul(along.mul(0.75).oneMinus()).mul(ragged), 0.55)).toVar()
            const glow = float(1.12).sub(cooled.div(life)).sub(ending).sub(along.mul(0.5)).sub(off.mul(off).mul(0.16))
            heat.assign(off.lessThanEqual(1.0).and(rich.greaterThan(0.08)).select(glow, -1.0))

            If(age.lessThan(0.48), () => {
                const lumps = solidNoise(vec3(ray.mul(8.0), inside.mul(3.4)), seed.add(uint(front ? 77 : 78))) as NF
                const turn = around.mul(TURN).toVar()
                const edge = sin(turn.mul(5.0).add(bias.x.mul(TURN))).add(sin(turn.mul(13.0).add(bias.y.mul(TURN)))).mul(0.03).add(0.85)
                const open = mix(-0.25, 1.35, smoothstep(0.13, 0.48, age)).sub(smoothstep(0.35, 0.95, inside).mul(torn).mul(0.2))
                const film = lumps.sub(open).mul(3.6).sub(cooled.mul(1.2))
                heat.assign(max(heat, inside.lessThan(edge).select(film, -1.0)))
            })
        })
        const lit = step(rank, min(age.div(0.14), 1.0).mul(1.02).sub(0.01))
        return stepped(lit.greaterThan(0.5).select(heat, -1.0), rank, [colors[WHITE]!, colors[BRIGHT]!, colors[INNER]!, ...cooling], 0.4)
    },
} satisfies NovaLook
