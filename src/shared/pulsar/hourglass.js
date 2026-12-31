import { BufferAttribute, BufferGeometry } from 'three/webgpu'
import { Fn, abs, clamp, cos, dot, exp, float, floor, int, length, max, mix, normalize, positionGeometry, select, sin, smoothstep, uniform, uint, uniformArray, varying, vec2, vec3 } from 'three/tsl'
import { createRng, deriveSeed } from '../rng.js'
import { MOST_BURSTS } from './bursts.js'
import { swing, swingIn } from './noise.js'
import { tubeOf } from './spec.js'
import { KNOTS } from './wobble.js'

// Star radii
const THROAT = 0.32

const TAU = 2 * Math.PI
// Radians around the tube, from the star outward: at full length, the rim curls just past the top
const CURL = 1.95
// Degrees: the Beam Width at which a beam spreads 0.2 radians each way
const USUAL_WIDTH = 12
// Size of each shell
const SHELLS = [0.66, 0.8, 0.94, 1.08, 1.2]
const ARC_LAYERS = [0.95, 1, 1.05]
// Radians that the light swirls between the star and the rim
const SWIRL = 1.15

const sheet = (columns, rows, layers) => {
    const places = []
    const index = []
    for (const layer of layers) {
        const first = places.length / 3
        for (let j = 0; j <= rows; j += 1) for (let i = 0; i <= columns; i += 1) places.push(i / columns, j / rows, layer)
        for (let j = 0; j < rows; j += 1) {
            for (let i = 0; i < columns; i += 1) {
                const at = first + j * (columns + 1) + i
                index.push(at, at + 1, at + columns + 1, at + 1, at + columns + 2, at + columns + 1)
            }
        }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(places), 3))
    geometry.setIndex(index)
    return geometry
}

/* x: a turn, 0–1. y: throat to rim, 0–1. z: the shell's size, negative below the star. */
export const hourglassGeometry = () => sheet(144, 64, SHELLS.flatMap((shell) => [shell, -shell]))
/* x: along the lit part of the arc's path, 0–1. y: across it, 0–1. z: the arc's number plus its layer's size ÷ 2. */
export const arcGeometry = (layers = ARC_LAYERS) => sheet(96, 14, Array.from({ length: MOST_BURSTS }, (_, i) => layers.map((layer) => i + layer / 2)).flat())
const RESTING = { start: 0, span: 0, height: 0, half: 0, age: 0, light: 0 }
// Radians: a front's tail, and the end of a path that keeps a glow, before both are too faint to see
const TAIL = 3
const KEPT = 2.9
const FAINTEST = 0.04

/* Light that glances through a thin sheet passes more of it, until the sheet's soft edge */
const thickness = (slant, soft) => smoothstep(0.03, soft, slant).div(slant.add(0.3))
const turned = (at, angle) => vec2(at.x.mul(cos(angle)).sub(at.y.mul(sin(angle))), at.x.mul(sin(angle)).add(at.y.mul(cos(angle))))

export const createBend = () => {
    const knots = uniformArray(Array.from({ length: KNOTS * 2 }, () => uniform('vec3').value), 'vec3')
    const [ripple, force, period] = [uniform(0), uniform(0), uniform(16, 'uint')]
    const at = (up, lower) => {
        const place = clamp(up, 0.0, 1.0).mul(KNOTS - 1).toVar()
        const first = floor(place).min(KNOTS - 2).toVar()
        const t = place.sub(first).toVar()
        const knot = (step) => knots.element(int(clamp(first.add(step), 0.0, KNOTS - 1).add(select(lower, KNOTS, 0))))
        const [a, b, c, d] = [-1, 0, 1, 2].map((step) => vec3(knot(step)).toVar())
        return b.add(c.sub(a).add(a.mul(2.0).sub(b.mul(5.0)).add(c.mul(4.0)).sub(d).add(b.sub(c).mul(3.0).add(d).sub(a).mul(t)).mul(t)).mul(t).mul(0.5))
    }
    return {
        at, ripple, force, period,
        write: (wobble) => {
            for (const [i, side] of [wobble.upper, wobble.lower].entries()) side.forEach((knot, j) => { knots.array[i * KNOTS + j].set(...knot) })
            ripple.value = wobble.ripple
            force.value = wobble.force
            period.value = wobble.period
        },
    }
}

export const bent = (point, { star, ring }, bend) => {
    const p = point.toVar()
    const out = length(p.xz).max(1e-5).toVar()
    const curl = abs(p.y).atan(ring.sub(out)).toVar()
    const move = bend.at(curl.div(CURL), p.y.lessThan(0.0)).mul(star).mul(cos(curl).max(0.0)).toVar()
    return vec3(p.x.add(p.x.div(out).mul(move.x)).add(move.y), p.y, p.z.add(p.z.div(out).mul(move.x)).add(move.z))
}

export const hourglass = ({ star, tube, throat, length: reach }, bend) => {
    const shell = abs(positionGeometry.z)
    const sign = select(positionGeometry.z.greaterThan(0.0), 1.0, -1.0)
    // More rows near the star, where the wall bends most on screen
    const curl = positionGeometry.y.mul(positionGeometry.y.mul(0.45).add(0.55)).mul(reach).mul(CURL)
    // A narrow shell stands taller, so that the rims don't line up
    const tall = tube.mul(float(1.12).sub(shell.mul(0.12)))
    const wide = tube.mul(shell)
    const turn = positionGeometry.x.mul(TAU)
    const way = vec2(cos(turn), sin(turn))
    const place = Fn(() => {
        // Below 0, the wall has crossed to the far side
        const hold = cos(curl).max(0.0).toVar()
        const move = bend.at(curl.div(CURL), positionGeometry.z.lessThan(0.0)).mul(star).mul(hold).toVar()
        const out = throat.add(move.x).mul(shell).add(wide.mul(float(1.0).sub(cos(curl)))).toVar()
        const wave = swingIn(vec3(way.mul(1.4).add(sign.mul(5.0)), curl.mul(1.2).sub(bend.ripple)), uint(7), bend.period).mul(bend.force).mul(star).mul(0.55)
        return vec3(way.x.mul(out).add(move.y), tall.mul(sin(curl)).add(wave.mul(sin(curl)).mul(hold.oneMinus())).mul(sign), way.y.mul(out).add(move.z))
    })()
    const facing = Fn(() => {
        const [rise, run] = [tall.mul(cos(curl)).toVar(), wide.mul(sin(curl)).toVar()]
        return normalize(vec3(way.x.mul(rise), run.mul(sign).negate(), way.y.mul(rise)))
    })()
    const [point, normal, around, along] = [varying(place), varying(facing), varying(way), varying(vec3(curl.div(CURL), positionGeometry.z, shell))]
    const at = curl.div(CURL)
    const shift = positionGeometry.z.mul(7.0)
    return {
        place, point,
        light: (eye, { flow, period, spin, salt, detail, sweep, way: turning, trail, wake = float(1.0), blur, width, glow, pole, pulse, bold }) => {
            const up = along.x.toVar()
            // Broad enough for the vertex stage, which saves half the cost up close
            const waves = varying(Fn(() => swingIn(vec3(turned(way, at.mul(SWIRL).mul(turning).sub(spin.mul(4.0))).mul(shell.mul(2.7)).add(shift), at.mul(2.0).sub(flow.mul(0.5))), salt, period.div(uint(2))))())
            const toward = normalize(eye.sub(point)).toVar()
            const slant = abs(dot(normalize(normal), toward)).toVar()
            const angle = up.mul(SWIRL).mul(turning).sub(spin)
            const side = turned(normalize(around), angle).mul(along.z.mul(3.0)).toVar()
            const drift = along.y.mul(7.0)
            const threads = swingIn(vec3(side.mul(4.6).add(drift), up.mul(2.2).sub(flow)), salt, period).mul(detail).toVar()
            const torn = up.div(reach).add(waves.mul(0.11)).add(threads.mul(0.12)).add(0.14)
            const rim = float(1.0).sub(smoothstep(0.84, 1.13, torn))
            // Where the wall curls out of sight across a beam, the light fades out in threads, or the beam would end in a straight cut
            const aside = toward.z.mul(around.x).sub(toward.x.mul(around.y)).div(length(around)).toVar()
            const square = slant.mul(slant).toVar()
            // At the star, the wall runs along the sight from above without a fold
            const across = float(1.0).sub(square).sub(aside.mul(aside)).max(0.0).mul(smoothstep(0.05, 0.3, up))
            const fold = mix(1.0, smoothstep(0.0, 0.45, square.add(threads.mul(0.35).add(waves.mul(0.2)).mul(square.mul(5.0).min(1.0)))), across)

            // A beam hugs the wall and trails with the swirl: its front, all that it swept while the frame was open, and a wake
            const aim = turned(sweep, up.mul(-0.7).mul(turning)).mul(select(along.y.greaterThan(0.0), 1.0, -1.0)).toVar()
            const lag = around.x.mul(aim.y).sub(around.y.mul(aim.x)).mul(trail).atan(dot(around, aim)).toVar()
            const wide = mix(0.7, 0.2, smoothstep(0.0, 0.4, up)).mul(width.div(USUAL_WIDTH)).toVar()
            const past = max(lag.sub(blur), 0.0).toVar()
            const swept = exp(past.div(wide).mul(past.div(wide)).mul(-0.5)).mul(float(1.0).sub(clamp(lag.div(blur.max(wide)), 0.0, 1.0).mul(0.45)))
            const seam = float(1.0).sub(smoothstep(2.4, 3.1, lag))
            const trailing = smoothstep(wide.mul(-1.3), wide.mul(0.7), lag).mul(swept.add(exp(past.mul(-1.4)).mul(0.22))).mul(seam)
            // Symmetric with no wake, so that the beam matches on both sides of a turn that stops
            const beam = mix(trailing, exp(lag.div(wide).mul(lag.div(wide)).mul(-1.39)).mul(0.75), wake.oneMinus())
            // Past half a turn a frame, there is no front left to see
            const lobe = mix(beam, 1.0, smoothstep(2.0, 5.0, blur))
            // The same light over a wider sweep is thinner, so every frame rate looks equally bright
            const gain = wide.mul(2.5).add(0.9).div(wide.mul(2.5).add(blur))
            const lamp = lobe.mul(gain).mul(glow.oneMinus().mul(2.0).min(1.0)).mul(2.1).add(glow.mul(1.1))
            const flicker = mix(pole, mix(1.0, pulse, 0.3), smoothstep(0.25, 0.95, up))

            const hot = mix(7.5, 3.2, smoothstep(0.0, 0.34, up)).sub(smoothstep(0.55, 1.0, up).mul(0.8)).add(bold.mul(4.5))
            const streaks = threads.mul(mix(0.2, 1.05, up)).add(waves.mul(mix(0.2, 0.5, up))).add(1.0).max(0.06)
            // A throat wider than the star would show its cut end
            const root = smoothstep(0.05, 0.75, abs(point.y).div(star))
            return max(hot.mul(root).mul(lamp).mul(flicker).mul(thickness(slant, mix(0.42, 0.6, smoothstep(0.4, 0.7, up)))).mul(streaks).mul(rim).mul(fold).mul(0.31), 0.0)
        },
        // At the star, light over light must not darken it
        body: smoothstep(0.03, 0.2, along.x),
        distance: (eye) => length(eye.sub(point)),
    }
}

export const fieldArcs = ({ ring, tube }) => {
    const slot = positionGeometry.z.floor()
    const layer = positionGeometry.z.sub(slot).mul(2.0)
    const [paths, states, spans] = [0, 1, 2].map(() => uniformArray(Array.from({ length: MOST_BURSTS }, () => uniform('vec4').value), 'vec4'))
    const [path, state, lit] = [paths, states, spans].map((list) => list.element(int(slot)))
    const across = positionGeometry.y.mul(2.0).sub(1.0)
    const curl = path.z.add(across.mul(path.w))
    const along = mix(lit.x, lit.y, positionGeometry.x)
    const turn = path.x.add(along.mul(path.y))
    const place = Fn(() => {
        const out = ring.sub(cos(curl).mul(tube).mul(layer)).toVar()
        // A resting lane shrinks to a point, which draws nothing
        return vec3(cos(turn).mul(out), tube.mul(sin(curl)).mul(layer), sin(turn).mul(out)).mul(state.x.greaterThan(0.0).select(1.0, 0.0))
    })()
    const facing = vec3(cos(turn).mul(cos(curl)), sin(curl).negate(), sin(turn).mul(cos(curl)))
    const [point, normal, at, run, now] = [varying(place), varying(facing), varying(vec3(along, across, layer)), varying(vec2(lit.z, path.w)), varying(state)]
    return {
        place, point,
        write: (bursts, { trail, rate, blur }) => {
            for (let i = 0; i < MOST_BURSTS; i += 1) {
                const { start, span, height, half, age, light } = bursts[i] ?? RESTING
                const front = age * rate
                const tail = front - blur - TAIL
                const from = Math.max(0, front < span - KEPT ? tail : Math.min(tail, span - KEPT))
                const to = Math.min(span, front + 0.3)
                paths.array[i].set(start, trail, height, half)
                states.array[i].set(light > FAINTEST && to > from ? light : 0, age, start, i)
                spans.array[i].set(from, to, span, 0)
            }
        },
        light: (eye, { salt, rate, blur }) => {
            const slant = abs(dot(normalize(normal), normalize(eye.sub(point)))).toVar()
            const bend = at.y.mul(at.y).toVar()
            // Strands that run with the field's lines, from rim to rim
            const strands = (size, salted, x, y, z, [half, seat]) => swing(vec3(x.add(y.mul(y).mul(0.5)).mul(size), y.mul(half).mul(0.8).add(z.mul(3.0)), seat.mul(2.0).add(salted)), salt)
            // The two broad ones fit the vertex stage, which leaves one noise a pixel
            const early = (size, more) => varying(Fn(() => strands(size, state.w.add(more), along, across, layer, [path.w, state.z]))())
            const threads = early(4.0, 0.0).toVar()
            const ridge = float(1.0).sub(abs(strands(10.0, now.w.add(5.0), at.x, at.y, at.z, [run.y, now.z]).add(threads.mul(0.35))).mul(1.7)).max(0.0).toVar()
            // Radians since the front went by; the front bows, so that its middle leads
            const lag = now.y.mul(rate).sub(at.x).sub(bend.mul(run.y).mul(0.6)).add(threads.mul(0.16)).toVar()
            const spent = max(lag.sub(blur), 0.0).toVar()
            // Seen face-on, the strands stand apart with dark between them; at the shell's edge they close up
            const open = smoothstep(0.15, 0.6, slant).toVar()
            const front = exp(spent.mul(-1.6)).mul(ridge.mul(ridge).mul(open.mul(0.9).add(0.6)).add(threads.mul(0.5)).add(mix(0.7, 0.0, open)).max(0.0))
            // The glow holds on in broad bands near the path's end, so what stays behind never closes into a ring
            const left = run.x.sub(at.x)
            const band = smoothstep(0.0, 0.4, early(1.7, 9.0)).mul(float(1.0).sub(smoothstep(1.4, 2.9, left)))
            const glow = exp(spent.div(rate).mul(-4.2)).mul(band).mul(ridge.mul(ridge).mul(1.5).add(threads.mul(0.5)).add(mix(0.6, 0.0, open)).max(0.0))
            const ends = smoothstep(0.0, 0.4, at.x).mul(float(1.0).sub(smoothstep(-1.0, 0.0, left.negate())))
            const edge = float(1.0).sub(smoothstep(0.4, 1.0, abs(at.y).add(threads.mul(0.2))))
            return max(smoothstep(-0.05, 0.3, lag).mul(front.mul(0.8).add(glow)).mul(ends).mul(edge).mul(now.x).mul(2.2).mul(smoothstep(0.0, 0.3, slant)).div(slant.mul(0.9).add(0.6)), 0.0)
        },
    }
}

export const buildFlares = (spec, strokes) => {
    strokes.clear()
    const { next } = createRng(deriveSeed(spec.seed, 33))
    const { tube } = tubeOf(spec)
    const count = Math.round(16 + spec.field * 22)
    const pieces = 64
    for (let i = 0; i < count * 2; i += 1) {
        const sign = i % 2 ? -1 : 1
        const shell = 0.72 + next() * 0.45
        const heading = (Math.floor(i / 2) + next() * 0.8) / count * TAU
        const end = 1.7 + next() ** 2 * 1.5
        const points = []
        for (let k = 0; k <= pieces; k += 1) {
            const curl = 0.04 + (end - 0.04) * (k / pieces) ** 1.4
            const out = spec.star * THROAT + shell * tube * (1 - Math.cos(curl))
            const turn = heading - curl / CURL * SWIRL * (spec.spin < 0 ? -1 : 1)
            points.push(Math.cos(turn) * out, sign * tube * (1.12 - 0.12 * shell) * Math.sin(curl), Math.sin(turn) * out)
        }
        strokes.add(points, 0.5 + next() * 0.5, 0.9 + next() * 0.6, next(), 0.1 * spec.star)
    }
    strokes.send()
}
export const throatOf = (spec) => spec.star * THROAT
export const wallOf = (spec) => tubeOf(spec).tube / spec.star * CURL
export const lengthOf = (spec) => 0.35 + 0.65 * spec.beamLength
