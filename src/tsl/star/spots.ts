import { Vector4, type Node } from 'three/webgpu'
import { Break, If, Loop, abs, bool, clamp, cos, dot, float, fract, int, length, max, min, mix, normalize, select, sin, smoothstep, sqrt, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl'
import type { NF, NV3 } from '../common'
import { createRng, deriveSeed } from '../../rng'
import { drift, salted, solidNoise } from './noise'
import type { StarShared } from './uniforms'

type Index = Node<'int'>

/* three.js's types leave out `name`, which nested loops need: both counters are `i` without one */
const each = (count: number, name: string, body: (index: Index) => void): void => {
    Loop({ start: 0, end: count, type: 'int', condition: '<', name } as { start: number, end: number, type: 'int' }, (inputs) => {
        body((inputs as unknown as Record<string, Index>)[name]!)
    })
}

const GROUPS = 14
const MARKS = 8
// In lead-spot radii: a group's reach from its center, and its half-height
const EXTENT = 4.5
const TALL = 2.7
// Star radii; a group this size reaches a chord of √2, a quarter turn
const LARGEST = Math.SQRT2 / EXTENT
// Radii at which a mark's pull fades to 0
const REACH = 2
const WIDE = 1.3
// Pull at the outer edge of the rim, and of the core
const RIM = 0.5
const CORE = 0.84
// Past this a pixel is core whatever the edge does, so reading stops
const SOLID = 1.05
// The most each push can move the rim, in pull
const RAGGED = 0.2
const TEETH = 0.25
// Share of full size at which a group appears, and how much Cover swells it after
const NEWBORN = 0.3
const SWELL = 0.7

const vectors = (count: number) => uniformArray<'vec4'>(Array.from({ length: count }, () => new Vector4(0, 0, 1, 1)), 'vec4')

export const createSpots = () => ({
    cover: uniform(0),
    // Per group, first to appear first. xyz: center on the star. w: cover where it appears.
    places: vectors(GROUPS),
    // Per group. x: lead spot's radius, in star radii. y: its farthest reach squared, as a chord.
    sizes: vectors(GROUPS),
    // Per mark, in lead-spot radii. xy: east and down from the group's center, z: radius. w: part in the breathing, −1 to 1.
    marks: vectors(GROUPS * MARKS),
})
export type Spots = ReturnType<typeof createSpots>

/* Cover only grows the groups, so its slider needs no reseed */
export const reseedSpots = (s: Spots, seed: number): void => {
    const rng = createRng(deriveSeed(seed, 41))
    const between = (low: number, high: number) => low + (high - low) * rng.next()
    const start = between(0, 2 * Math.PI)
    for (let i = 0; i < GROUPS; i += 1) {
        const late = i / (GROUPS - 1)
        const lon = start + i * 2.39996 + between(-0.35, 0.35)
        const south = i % 2 === 0 ? 1 : -1
        const lat = south * (between(0.14, 0.5) + late * late * between(0.15, 0.85))
        const size = between(0.075, 0.115) + late * late * between(0.02, 0.1)
        ;(s.places.array![i] as Vector4).set(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon), 0.02 + 0.68 * late)
        ;(s.sizes.array![i] as Vector4).set(size, (size * (1 + SWELL) * EXTENT) ** 2, 0, 0)
        const mark = (j: number, x: number, y: number, radius: number) => {
            (s.marks.array![i * MARKS + j] as Vector4).set(x, y * south, radius, between(-1, 1))
        }
        // The star turns toward +x, so the lead spot sits there and the rest trail
        const lead = 1.2
        mark(0, lead, 0, 1)
        mark(1, lead + between(-0.9, 0.5), between(-0.8, 0.8), between(0.4, 0.75))
        mark(2, lead - between(2.1, 2.9), between(0.1, 0.6), between(0.45, 0.85))
        for (let j = 3; j < MARKS; j += 1) mark(j, lead - between(0.8, 4.2), between(-0.9, 1.3), between(0.16, 0.36))
    }
}

/* Call inside the surface's Fn. Where `clear`, read the field at `at` and add `glow`; elsewhere `heat` is final. */
export const readSpots = (from: NV3, u: StarShared, s: Spots) => {
    const angle = fract(u.phase.mul(u.churns)).mul(2 * Math.PI).toVar()
    const beat = vec2(sin(angle), cos(angle)).toVar()
    // Squares of the marks' weights, so overlapping marks join without swelling
    const sum = float(0.0).toVar()
    const away = vec3(0.0).toVar()
    // x: weights. y: weights × squared distance to each mark's middle.
    const spread = vec2(0.0).toVar()
    // `sum`'s weights × each mark's radius in art pixels, so wide/sum is the spot's size
    const wide = float(0.0).toVar()
    each(GROUPS, 'group', (group) => {
        const place = s.places.element(group).toVar()
        const past = s.cover.sub(place.w).toVar()
        If(past.lessThanEqual(0.0).or(sum.greaterThan(SOLID * SOLID)), () => { Break() })
        const shape = s.sizes.element(group).toVar()
        const facing = dot(from, place.xyz).toVar()
        const far = float(2.0).sub(facing.mul(2.0)).toVar()
        If(far.lessThan(shape.y), () => {
            const size = min(shape.x.mul(smoothstep(0.0, 0.3, past).mul(1 - NEWBORN).add(NEWBORN)).mul(s.cover.mul(SWELL).add(1.0)), LARGEST).toVar()
            If(far.lessThan(size.mul(size).mul(EXTENT * EXTENT)), () => {
                const across = sqrt(max(float(1.0).sub(place.y.mul(place.y)), 0.0001)).toVar()
                const east = vec3(place.z, 0.0, place.x.negate()).div(across).toVar()
                const down = vec3(place.x.mul(place.y).negate().div(across), across, place.z.mul(place.y).negate().div(across)).toVar()
                // An equal-area map, so the far side can't fold back onto the near one
                const here = vec2(dot(from, east), dot(from, down)).mul(sqrt(float(2.0).div(facing.add(1.0)))).div(size).toVar()
                const pull = vec4(0.0).toVar()
                If(abs(here.y).lessThan(TALL), () => { each(MARKS, 'mark', (mark) => {
                    If(sum.greaterThan(SOLID * SOLID), () => { Break() })
                    const m = s.marks.element(group.mul(int(MARKS)).add(mark)).toVar()
                    const sway = beat.x.mul(m.w).add(beat.y.mul(float(1.0).sub(m.w.mul(m.w)))).toVar()
                    const radius = m.z.mul(sway.mul(0.12).add(1.0)).toVar()
                    const to = here.sub(m.xy).add(vec2(sway, beat.x.mul(m.w)).mul(0.12)).toVar()
                    const near = dot(to.mul(vec2(1 / WIDE, 1.0)), to.mul(vec2(1 / WIDE, 1.0))).div(radius.mul(radius).mul(REACH * REACH)).toVar()
                    If(near.lessThan(1.0), () => {
                        const art = radius.mul(size).mul(u.pixels).mul(0.5).toVar()
                        const seen = smoothstep(0.9, 1.6, art)
                        const weight = float(1.0).sub(near).mul(float(1.0).sub(near)).mul(seen).toVar()
                        sum.addAssign(weight.mul(weight))
                        wide.addAssign(weight.mul(weight).mul(art))
                        pull.addAssign(vec4(to, 1.0, dot(to, to)).mul(weight))
                    })
                }) })
                away.addAssign(east.mul(pull.x).add(down.mul(pull.y)).mul(size))
                spread.addAssign(vec2(pull.z, pull.w.mul(size).mul(size)))
            })
        })
    })
    const depth = sqrt(sum).toVar()
    const reach = length(away).toVar()
    const heat = float(1.0).toVar()
    const clear = bool(true).toVar()
    If(depth.greaterThan(SOLID), () => {
        clear.assign(false)
        heat.assign(0.4 / 7)
    }).ElseIf(depth.greaterThan(RIM - RAGGED - TEETH), () => {
        const room = smoothstep(2.5, 8.0, wide.div(sum)).toVar()
        const ragged = solidNoise(from.mul(11.0).add(drift(u, 1, 0.35)), salted(u, 70)).sub(0.5)
        const edge = depth.add(ragged.mul(room.add(1.0)).mul(RAGGED)).toVar()
        If(edge.greaterThan(RIM - TEETH), () => {
            // Read by direction from the spot's middle, so streaks run outward
            const outward = away.div(max(reach, 0.0001)).toVar()
            const across = reach.div(depth).mul(u.pixels).mul(0.5).toVar()
            // 1 where the pulls agree; −1 where they cancel and the direction spins, so the rim frays by place
            const agree = smoothstep(0.4, 0.8, reach.mul(reach).div(max(spread.x.mul(spread.y), 0.000001))).mul(2.0).sub(1.0).toVar()
            const steady = max(agree, 0.0).toVar()
            const grain = select(agree.greaterThan(0.0), outward.mul(8.0).add(from.mul(3.0)), from.mul(27.0))
            const tuft = solidNoise(grain.add(drift(u, -1, 0.3)), salted(u, 71)).sub(0.5).mul(abs(agree)).toVar()
            const comb = tuft.mul(smoothstep(2.0, 6.0, across)).toVar()
            const large = smoothstep(12.0, 40.0, across).mul(steady).toVar()
            const bridge = float(0.0).toVar()
            If(large.greaterThan(0.0), () => {
                const stroke = solidNoise(outward.mul(24.0).add(from.mul(7.0)).add(tuft.mul(5.0)).add(drift(u, 1, 0.3)), salted(u, 72)).sub(0.5).toVar()
                comb.assign(mix(comb, stroke.mul(clamp(tuft.mul(1.6).add(0.65), 0.15, 1.0)), large.mul(0.8)))
                bridge.assign(smoothstep(0.06, 0.18, tuft).mul(smoothstep(0.1, 0.18, stroke)).mul(large))
            })
            const longer = tuft.mul(large).toVar()
            // A small spot gives up some core, so its rim stays a pixel wide
            const core = mix(0.91, CORE, room)
            // Heats near the middle of a palette step barely dither
            If(edge.add(comb.mul(0.2)).add(longer.mul(0.3)).greaterThan(RIM), () => {
                clear.assign(false)
                heat.assign(clamp(float(1.7 / 7).sub(comb.mul(select(agree.greaterThan(0.0), float(0.6), float(0.25)))), 0.0, 1.0))
            })
            // The teeth stop short of the middle, where they meet in a star
            const calm = smoothstep(CORE, 1.0, depth).oneMinus().toVar()
            If(edge.add(comb.mul(0.3).sub(longer.mul(0.36)).mul(calm)).greaterThan(core), () => { heat.assign(0.4 / 7) })
            If(clear.not().and(bridge.mul(calm).mul(smoothstep(0.55, 0.7, depth)).greaterThan(0.5)), () => { heat.assign(3.5 / 7) })
        })
    })
    // Shifts under one radius, so the point can't reach the center, where it has no direction
    const at = normalize(from.sub(away.div(max(max(depth, 1.0), reach.div(0.9)))))
    return { at: at as NV3, glow: smoothstep(0.02, RIM, depth).mul(0.07) as NF, clear, heat }
}
