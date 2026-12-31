import { If, Loop, abs, dot, float, max, min, mix, normalize, pow, sin, smoothstep, vec2 } from 'three/tsl'
import { solidNoise } from '../../noise.js'
import { fraction } from '../numbers.js'
import { askew, ridge, salted, swing } from '../parts.js'
import { ease, mix as blend } from '../prominences/curve.js'
import { createStream, unbox } from './parts.js'
import { underEdge } from './source.js'
import { HOT, spill, tone } from './tones.js'

// Shares of the reach
const LENGTHS = [0.95, 0.55, 0.75]

const style = (source, front) => {
    const { star: { seed }, knobs: c } = source
    const stream = createStream(source, 17, 2, 0.03, 0)
    const unevenAt = source.orbit(1, 0.4)
    const grainAt = source.orbit(1, 0.7)
    const lengthAt = source.orbit(-1, 0.5)
    const licksAt = createStream(source, 11, 1.6, 0.35, 1)
    const breath = source.wave(1)
    const helmets = front ? null : source.list(2, (add, roots) => {
        LENGTHS.forEach((share, i) => {
            const { x, y, z, any } = roots[i]
            const lean = source.gaze({ x, y: y * 0.65, z })
            const seen = ease(0.1, 0.5, lean.short)
            const long = Math.max(c.reach.value * share * seen * blend(0.88, 0.98, c.pulse.value), 0.001)
            const wide = blend(0.4, 0.62, fraction(any * 7.7)) * blend(0.5, 1, seen) * Math.min(1, 0.45 + c.reach.value)
            const bend = blend(0.25, 0.6, fraction(any * 3.1)) * (fraction(any * 13.7) > 0.5 ? 1 : -1) * long
            const span = Math.max(Math.atan(wide * 1.5 + Math.abs(bend)), Math.asin(Math.min(1, wide * 1.5 / Math.max(1 - underEdge(source.star), 0.1))))
            const room = { angle: Math.atan2(lean.y, lean.x), span, low: 0.9, high: 1 + long }
            add(room, lean.x / lean.short, lean.y / lean.short, 1 / long, bend, wide, any * 40, blend(0.65, 1.35, fraction(any * 17.3)))
        })
    })
    /* `tall` is 0–1 along a helmet; `smooth` is the distance from its middle, 1 on the outline */
    const within = (at, item, then) => {
        const one = helmets .read(item).toVar()
        const along = dot(at, one.xy).toVar()
        const tall = max(along.sub(1.0), 0.0).mul(one.z).toVar()
        If(along.greaterThan(0.0).and(tall.lessThan(1.0)), () => {
            const two = helmets .read(item, 1).toVar()
            const bow = tall.mul(tall).mul(one.w).add(sin(tall.mul(5.0).add(two.y)).sub(sin(two.y)).mul(tall).mul(two.x).mul(0.22))
            const across = dot(at, vec2(one.y, one.x.negate())).sub(bow).toVar()
            const bulb = smoothstep(0.0, 0.6, tall).oneMinus()
            const flank = across.greaterThan(0.0).select(two.z, float(2.0).sub(two.z))
            then(tall, abs(across).div(two.x.mul(flank).mul(bulb.mul(0.72).add(tall.oneMinus().sqrt().mul(0.28))).max(0.001)).toVar())
        })
    }
    return {
        paint: (place) => {
            const { at, t, h, rim, steady, lap: uneven } = place
            const blaze = mix(0.45, 1.15, c.strength).add(c.pulse.mul(0.1)).toVar()
            const readGrain = () => swing(askew(stream(place)).add(grainAt), salted(seed, 62)).toVar()
            const baseOf = (grain) => uneven.mul(0.5).add(grain.mul(0.12)).add(0.42).toVar()
            if (!helmets) return spill(baseOf(readGrain()).add(blaze.mul(0.46)).add(h.mul(mix(14.0, 5.0, smoothstep(-0.3, 0.5, uneven)))))

            const awake = smoothstep(-0.45, 0.35, uneven).toVar()
            const slope = max(mix(9.0, 2.7, awake), float(0.9).div(c.reach)).toVar()
            const wild = mix(0.15, 0.62, awake).toVar()
            const pole = smoothstep(0.66, 0.92, abs(rim.y)).toVar()
            const most = max(pole.mul(0.8), awake.mul(0.42)).toVar()
            const { first, count } = helmets.near(at)
            // A phone's GPU pays for both sides of a branch that splits a pixel group, so one branch holds every read
            const near = t.lessThan(max(most, 0.03).mul(1.301)).or(h.lessThan(0.001)).or(baseOf(float(1.0)).add(0.121).add(wild.mul(1.2)).greaterThan(h.mul(slope))).toVar()
            Loop(count, ({ i }) => { within(at, first.add(i), (tall, smooth) => { near.assign(near.or(smooth.lessThan(tall.oneMinus().mul(0.5).mul(tall.mul(1.1).add(0.22)).add(1.0)))) }) })
            const heat = float(-1.0).toVar()
            If(near, () => {
                const grain = readGrain()
                const lick = swing(unbox(licksAt(place)), salted(seed, 76)).toVar()
                const rough = lick.mul(0.75).add(grain.mul(0.45)).toVar()
                heat.assign(baseOf(grain).add(0.12).add(rough.mul(min(h.mul(9.0), 1.0)).mul(wild)).sub(h.mul(slope)))
                Loop(count, ({ i }) => {
                    const item = first.add(i).toVar()
                    within(at, item, (tall, smooth) => {
                        const off = smooth.sub(rough.min(tall.oneMinus().mul(0.5)).mul(tall.mul(1.1).add(0.22))).max(0.0).toVar()
                        const body = off.mul(off.add(1.0)).mul(0.5).oneMinus().mul(tall.mul(0.6).oneMinus()).mul(1.1)
                        heat.assign(max(heat, body.sub(smoothstep(0.25, 1.0, tall).mul(max(rough.mul(-1.6).add(0.65), 0.2)).add(tall.mul(tall).mul(tall).mul(0.35)))))
                    })
                })
                If(t.lessThan(max(most, 0.03).mul(1.301)), () => {
                    const foot = normalize(mix(at, vec2(at.x.mul(h.mul(0.55).oneMinus().max(0.3)), at.y), pole)).toVar()
                    const still = steady(foot).toVar()
                    const tall = t.div(pow(solidNoise(askew(still.mul(7.0)).add(lengthAt), salted(seed, 64)), 2.0).mul(most).max(0.03)).sub(lick.mul(0.3)).max(0.0).toVar()
                    const body = tall.mul(0.5).oneMinus().mul(0.75).toVar()
                    const thin = smoothstep(0.35, 1.0, tall).mul(0.6).toVar()
                    If(tall.lessThan(1.0).and(body.sub(thin).greaterThan(max(heat, 0.0))), () => {
                        const hair = smoothstep(tall.mul(0.6).add(0.3), 0.95, ridge(swing(askew(still.mul(8.0)).add(grainAt), salted(seed, 77))))
                        heat.assign(max(heat, hair.mul(body).sub(thin)))
                    })
                })
                heat.mulAssign(grain.mul(0.2).add(breath.mul(0.04)).add(1.0))
                heat.assign(heat.mul(blaze).sub(smoothstep(0.85, 1.0, t)))
            })
            return tone(heat, HOT)
        },
        lap: (rim) => swing(rim.mul(2.6).add(unevenAt), salted(seed, 63)),
    }
}
export const streamers = { style, front: [-0.12, 0.004] }
