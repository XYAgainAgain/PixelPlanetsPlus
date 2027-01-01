import {
    Fn, If, abs, atan, clamp, cos, cross, dot, float, length, max, min, mix, normalize, positionGeometry, select, sin, smoothstep, sqrt, struct, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { hostColor, hostCover } from '../../light.js'
import { spreadSeed } from '../../rng.js'
import { clockOf, writeColors } from '../corona/entry.js'
import { fraction } from '../numbers.js'
import { starBulge } from '../shape.js'
import { BURST_MIDDLE, burstRoom, drawBurst, readBurst } from './bursts.js'
import { CARD_STEPS, HOOP_SIDE, ROOT, cardBreath, cardRoom, drawCard, readCard } from './cards.js'
import { createFire, createFireKnobs } from './fire.js'
import { headOn } from './parts.js'
import { BURST, CARD, readPiece } from './pieces.js'
import { drawRope, readRope } from './ropes.js'
import { smoothBurst, smoothCard, smoothRibbon, smoothRope } from './smooth.js'

const COLORS = 12
// Half-width in pixels under which a rope fades and stops getting thinner
const LEAST = 1.1
// The share of its width a rope keeps in the tightest bend
const SLIMMEST = 0.5
// Star radii over which a foot fades into the ground
const SINK = 0.05
// The same that a rope on the ground passes over the mesh's flat faces
const LIFT = 0.02

export const createFireUniforms = (three) => {
    const knobs = createFireKnobs()
    return {
        knobs, fire: createFire(three, knobs), written: '',
        seed: uniform(1, 'uint'), phase: uniform(0), time: uniform(0), outline: uniform(0), squash: uniform(1), swell: uniform(1),
        colors: Array.from({ length: COLORS }, () => uniform('vec3')),
        // The camera from a perfectly round star of radius 1, and pixels per star radius at distance 1
        eye: uniform('vec3'), focal: uniform(1),
    }
}

export const writeFire = (f, entry, focal, phase, eye, clocks, fades) => {
    const { settings: { seed, outline, squash }, corona: { activity, flares } } = entry
    const { swell, time } = clockOf(entry, phase)
    f.seed.value = spreadSeed(seed)
    f.phase.value = fraction(phase)
    f.time.value = time
    f.outline.value = outline
    f.squash.value = squash
    f.swell.value = swell
    const { x, y, z } = f.eye.value.set(eye.x / swell, eye.y / squash / swell, eye.z / swell)
    f.focal.value = focal
    writeColors(f.colors, entry.colors)
    const written = `${seed} ${activity} ${flares}`
    if (f.written !== written) {
        f.written = written
        f.fire.write({ seed, activity, scale: flares })
    }
    const facing = ([a, b, c]) => (a * x + b * y + c * z - 1) / Math.hypot(x - a, y - b, z - c)
    f.fire.update(f.phase.value, { squash, colors: f.colors.map(({ value }) => value), facing }, clocks, fades)
}

// Below, a point is `round` where the star is a unit ball, before the squash and the pulse
const toMesh = (f, round) => round.mul(vec3(1.0, f.squash, 1.0)).mul(f.swell)
const toRound = (f, at) => at.div(vec3(1.0, f.squash, 1.0))
const bulgeOf = (f, toward) => {
    const edge = float(1.0).toVar()
    If(f.outline.greaterThan(0.0), () => { edge.assign(starBulge(normalize(toward.mul(vec3(1.0, f.squash, 1.0))).toVar(), f.seed, f.outline, f.time)) })
    return edge
}
const pixelsAt = (f, round) => f.focal.div(max(length(f.eye.sub(round)), 0.0001))
/* `deep` is 1 in the middle of the disc and 0 at its edge; `past` is the share of this pixel outside it */
const discOf = (f, round, edge) => {
    const way = normalize(round.sub(f.eye))
    const far = length(cross(f.eye, way)).div(edge).toVar()
    return { deep: sqrt(max(float(1.0).sub(far.mul(far)), 0.0)).toVar(), past: clamp(far.sub(1.0).mul(pixelsAt(f, round)).add(0.5), 0.0, 1.0).toVar() }
}
const glowing = ({ color, alpha, hides }, shown = 1.0) => {
    const cover = hostCover(alpha.mul(shown)).toVar()
    return vec4(hostColor(color).mul(cover), cover.mul(hides))
}

const createCards = (f) => {
    const { knobs } = f
    return {
        place: (out) => {
            const card = readCard()
            const foot = card.at.xyz
            const toEye = normalize(f.eye.sub(foot)).toVar()
            // A foot that points straight at the eye or away from it has no side
            const aside = cross(foot, toEye).toVar()
            const side = select(length(aside).lessThan(0.0001), card.way.xyz, aside.div(max(length(aside), 0.0001))).toVar()
            const facing = mix(0.82, 1.0, abs(dot(card.way.xyz, side))).toVar()
            const up = smoothstep(knobs.rim, knobs.face, dot(foot, toEye)).oneMinus()
            const shape = vec2(card.size.x.mul(facing), card.size.y.mul(cardBreath(card, f.phase)).mul(up).mul(facing)).toVar()
            const flame = max(card.at.w, 0.0).toVar()
            const pixels = pixelsAt(f, foot).toVar()
            const pad = float(2.0).div(pixels)
            const span = min(shape.x.mul(mix(HOOP_SIDE, 1.0, flame)).add(shape.y.mul(flame).mul(1.05)).add(0.03).add(pad), Math.PI).toVar()
            const dome = mix(1.0, 0.45, smoothstep(0.5, 1.0, abs(positionGeometry.x)))
            const high = shape.y.mul(mix(cardRoom(knobs.thickness), 1.0, flame)).mul(dome).add(0.02).add(pad).add(1.0).div(cos(span.div(CARD_STEPS)))
            const turn = span.mul(positionGeometry.x).toVar()
            const at = foot.mul(cos(turn)).add(side.mul(sin(turn))).mul(select(positionGeometry.y.lessThan(0.5), float(1.0 - ROOT), high))
            // Under 3 pixels tall it is only a stray dot
            const ground = select(shape.y.mul(pixels).lessThan(3.0), foot, at).toVar()
            const edge = bulgeOf(f, normalize(ground))
            out({ at: ground.mul(edge), near: vec4(ground, edge), a: card.at, b: vec4(side, card.way.w), c: vec4(shape, 0.0, 0.0), d: card.size, e: card.odds })
        },
        paint: ({ near, a, b, c, d, e }) => {
            const out = vec4(0.0).toVar()
            const [ground, edge] = [near.xyz, near.w]
            const { deep, past } = discOf(f, ground.mul(edge), edge)
            const shown = max(past, clamp(knobs.face.sub(deep).div(knobs.face.sub(knobs.rim)), 0.0, 1.0)).toVar()
            const up = length(ground).sub(1.0).toVar()
            If(shown.greaterThan(0.0).and(up.greaterThan(-ROOT)), () => {
                const drawn = drawCard({
                    x: atan(dot(ground, b.xyz), dot(ground, a.xyz)).toVar(), up, wide: c.x, tall: c.y, kind: a.w, heat: b.w, salt: d.z, breaths: d.w, odds: e,
                    phase: f.phase, samples: pixelsAt(f, ground).mul(2.0).toVar(),
                }, knobs, true)
                // The ground cuts a foot in front of the disc, so the foot fades into it
                out.assign(glowing(smoothCard(drawn, past, f.colors, knobs.soft), shown.mul(mix(smoothstep(0.0, SINK, up), 1.0, past))))
            })
            return out
        },
    }
}

const createRopes = (f) => {
    const { knobs } = f
    /* xyz: from the rope's middle to its side. w: the true half-width in pixels. Pieces work out the knot they share alike, so their corners meet. */
    const knot = (at, last, next, wide, foot, lies) => {
        const up = normalize(select(lies, at, f.eye.sub(at))).toVar()
        const across = (way) => way.sub(up.mul(dot(way, up)))
        const [back, on] = [across(at.sub(last)).toVar(), across(next.sub(at)).toVar()]
        const side = cross(back.add(on), up).toVar()
        const [near, far] = [max(length(back), 0.00001).toVar(), max(length(on), 0.00001).toVar()]
        // Slimmer than its bend, where the inner side would fold over itself
        const bend = min(near, far).div(max(length(back.div(near).sub(on.div(far))), 0.0001))
        const half = select(foot.greaterThan(0.5), wide, clamp(bend, wide.mul(SLIMMEST), wide)).mul(pixelsAt(f, at)).toVar()
        return vec4(side.div(max(length(side), 0.000001)).mul(max(half, LEAST).div(pixelsAt(f, at))), half).toVar()
    }
    return {
        place: (out) => {
            const rope = readRope()
            const bulges = []
            const [before, from, to, after] = [rope.before, rope.from, rope.to, rope.after].map(({ xyz }) => {
                const at = toRound(f, xyz).toVar()
                const bulge = bulgeOf(f, normalize(at))
                bulges.push(bulge)
                return at.mul(bulge).toVar()
            })
            const lies = rope.root.w.greaterThan(0.5)
            const one = knot(from, before, to, rope.ends.x, rope.before.w, lies)
            const two = knot(to, from, after, rope.ends.y, rope.after.w, lies)
            // A rope that turns end-on swaps its sides, which would pinch the piece
            two.xyz.mulAssign(select(dot(one.xyz, two.xyz).lessThan(0.0), -1.0, 1.0))
            const end = positionGeometry.x
            const spot = mix(from, to, end).add(mix(one.xyz, two.xyz, end).mul(positionGeometry.y.mul(2.0).sub(1.0))).toVar()
            // 0 at a rope's feet, 1 from the next knot on
            const cap = select(end.lessThan(0.5), rope.before.w, rope.after.w).oneMinus().toVar()
            const at = spot.toVar()
            // Bent over the ground, which would cut the sides of a wide one
            If(lies, () => { at.mulAssign(length(mix(from, to, end)).div(length(at))) })
            // Toward the eye along its line of sight, so the ground cuts a rope only at its feet
            at.addAssign(normalize(f.eye.sub(at)).mul(select(lies, LIFT, length(mix(one.xyz, two.xyz, end)).mul(cap))))
            const turned = headOn(dot(rope.root.xyz, normalize(f.eye.sub(rope.root.xyz)))).mul(rope.look.w.oneMinus())
            out({ at, near: vec4(at, cap), far: vec4(spot, 0.0), a: vec4(from, rope.from.w), b: vec4(to, rope.to.w), c: one, d: two, e: rope.ends, f: rope.look, g: vec3(bulges[1], turned, 0.0) })
        },
        paint: ({ near, far, a, b, c: sideA, d: sideB, e: ends, f: look, g }) => {
            const out = vec4(0.0).toVar()
            const { deep, past } = discOf(f, near.xyz, g.x)
            const spot = far.xyz
            // Worked out per pixel, because a sheared piece's two triangles would stretch the texture apart
            const way = b.xyz.sub(a.xyz).toVar()
            const awayFrom = (side) => normalize(way.sub(side.mul(dot(way, side).div(max(dot(side, side), 1e-12)))))
            const begun = max(dot(spot.sub(a.xyz), awayFrom(sideA.xyz)), 0.0).toVar()
            const left = max(dot(b.xyz.sub(spot), awayFrom(sideB.xyz)), 0.0)
            const t = begun.div(max(begun.add(left), 1e-6)).toVar()
            const side = mix(sideA.xyz, sideB.xyz, t).toVar()
            const across = clamp(dot(spot.sub(a.xyz).sub(way.mul(t)), side).div(max(dot(side, side), 1e-12)), -1.0, 1.0).toVar()
            const half = mix(sideA.w, sideB.w, t).toVar()
            const thin = smoothstep(0.0, LEAST, half)
            drawRope({
                along: mix(a.w, b.w, t), across, fuel: mix(ends.z, ends.w, t).toVar(), wide: max(half, LEAST).toVar(), bump: vec2(across, 0.0), deep, inside: past.lessThan(1.0),
                salt: look.x, glow: look.y, tear: look.z, steady: look.w, turned: g.y,
            }, knobs, {
                ribbon: (ink) => { out.assign(glowing(smoothRibbon(ink, across, past, f.colors), smoothstep(0.0, 1.0, near.w))) },
                plasma: (heat) => { out.assign(glowing(smoothRope(heat, across, past, f.colors, knobs.soft), thin.mul(smoothstep(0.0, 0.25, near.w)))) },
            })
            return out
        },
    }
}

const createBursts = (f) => ({
    place: (out) => {
        const burst = readBurst()
        const root = burst.at.xyz
        const facing = headOn(dot(root, normalize(f.eye.sub(root)))).toVar()
        const edge = bulgeOf(f, root)
        const toward = normalize(f.eye).toVar()
        const right = normalize(cross(toward, select(abs(toward.y).lessThan(0.9), vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0)))).toVar()
        const spot = positionGeometry.xy.mul(2.0).sub(1.0).mul(burstRoom(burst)).mul(burst.at.w).mul(1.1)
        const at = root.mul(edge.add(burst.size.w.mul(burst.at.w).mul(BURST_MIDDLE))).add(right.mul(spot.x)).add(cross(toward, right).mul(spot.y)).toVar()
        // Slid along its line of sight to just before the ball, which would cut into a flat picture of it
        const far = dot(f.eye, toward).toVar()
        const front = min(f.outline.add(1.002), far.add(1.0).mul(0.5))
        const slid = f.eye.add(at.sub(f.eye).mul(far.sub(front).div(max(far.sub(dot(at, toward)), 0.0001))))
        const round = select(facing.greaterThan(0.01), slid, root).toVar()
        out({ at: round, near: vec4(round, 0.0), a: burst.at, b: burst.way, c: burst.size, d: burst.look, g: vec3(edge, facing, burst.left) })
    },
    paint: ({ near, a: spot, b: way, c: size, d: look, g }) => {
        const up = spot.xyz
        const one = normalize(way.xyz.sub(up.mul(dot(up, way.xyz)))).toVar()
        const two = cross(up, one).toVar()
        const sight = normalize(near.xyz.sub(f.eye)).toVar()
        const fall = min(dot(sight, up), -0.05).toVar()
        const onPlane = (lift) => {
            const high = g.x.add(lift.mul(spot.w)).toVar()
            const at = f.eye.add(sight.mul(high.sub(dot(f.eye, up)).div(fall))).sub(up.mul(high)).toVar()
            return vec2(dot(at, one), dot(at, two)).div(spot.w)
        }
        const heat = drawBurst({ onPlane, salt: way.w, size, look, width: spot.w.mul(pixelsAt(f, up)).mul(2.0), turned: g.y, left: g.z })
        return glowing(smoothBurst(heat, f.colors, f.knobs.soft))
    },
})

// What a corner hands to the pixels, for every kind of piece alike: `at` places it, and only `near` and `far` change across a piece
const FLAT = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
const Corner = struct({ at: 'vec3', near: 'vec4', far: 'vec4', ...Object.fromEntries(FLAT.map((name) => [name, 'vec4'])) })

/* One shader for all three kinds, because a driver takes 10–60 ms to build even an empty one */
export const createFireParts = (f) => {
    const [ropes, cards, bursts] = [createRopes(f), createCards(f), createBursts(f)]
    const byKind = (kind, run) => { If(kind.lessThan(CARD - 0.5), () => { run(ropes) }).ElseIf(kind.lessThan(BURST - 0.5), () => { run(cards) }).Else(() => { run(bursts) }) }
    const corner = Fn(() => {
        const kind = readPiece().at(-1).w
        const made = Corner(vec3(0.0), ...Array.from({ length: 2 + FLAT.length }, () => vec4(0.0))).toVar()
        byKind(kind, ({ place }) => place(({ g = vec3(0.0), ...all }) => { for (const [name, value] of Object.entries({ ...all, g: vec4(g, kind) })) made.get(name).assign(value) }))
        return made
    })()
    const passed = Object.fromEntries(['near', 'far', ...FLAT].map((name) => [name, varying(corner.get(name))]))
    for (const name of FLAT) passed[name].setInterpolation('flat')
    return {
        geometries: [f.fire.cards, f.fire.ropes, f.fire.bursts],
        position: toMesh(f, corner.get('at')),
        color: Fn(() => {
            const out = vec4(0.0).toVar()
            byKind(passed.g.w, ({ paint }) => { out.assign(paint(passed)) })
            return out
        })(),
    }
}
