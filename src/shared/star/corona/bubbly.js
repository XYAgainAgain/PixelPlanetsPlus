import { If, Loop, abs, dot, float, max, normalize, sin, smoothstep, vec2 } from 'three/tsl'
import { fraction } from '../numbers.js'
import { ease, mix as blend } from '../prominences/curve.js'
import { FLAME, HOT, tone } from './tones.js'

const FLAMES = 11

const gather = (roots, index, spread) => {
    const [first] = roots
    const count = first .any > 0.5 ? 4 : 3
    const home = index % count
    const turn = first .any * 40 + (home + roots[home] .any * 0.5) * 4 / count
    const y = (home % 2 ? 0.55 : -0.45) + roots[home] .x * 0.3
    const flat = Math.sqrt(1 - y * y)
    const { x, y: up, z } = roots[index]
    const at = { x: Math.cos(turn) * flat + x * spread, y: y + up * spread, z: Math.sin(turn) * flat + z * spread }
    const long = Math.hypot(at.x, at.y, at.z)
    return { x: at.x / long, y: at.y / long, z: at.z / long }
}

const style = (source, front, soft) => {
    const { star, knobs: c } = source
    const room = () => Math.min(c.reach.value, 0.7) * blend(0.7, 1, c.strength.value) * blend(0.86, 1, c.pulse.value)
    if (front) {
        const flames = source.list(2, (add, roots) => {
            for (let i = 0; i < FLAMES; i += 1) {
                const { any } = roots[i + 9]
                const lean = source.gaze(gather(roots, i + 9, 0.42))
                const one = fraction(any * 5.7)
                const life = source.clock(3, any + 0.45)
                const tall = room() * blend(0.45, 1.1, one) * Math.sin(life * Math.PI) ** 0.6 * ease(0.08, 0.35, lean.short)
                if (tall < 0.01) continue
                const curl = (fraction(any * 13.1) > 0.5 ? 1 : -1) * blend(0.35, 1.05, life)
                // The foot sinks where the tip would pass the reach
                const foot = Math.min(lean.short ** 0.18 + ease(0.6, 1, life) * c.reach.value * 0.3 - tall * 0.12, Math.sqrt((1 + c.reach.value) ** 2 - (tall * (Math.abs(curl) + 0.17)) ** 2) - tall)
                const place = { angle: Math.atan2(lean.y, lean.x), span: Math.asin(Math.min(1, tall * 1.4 / foot)), low: foot, high: foot + tall * 1.35 }
                add(place, lean.x / lean.short, lean.y / lean.short, foot, 1 / tall, curl, fraction(source.clock(6) + one) * 2 * Math.PI, blend(0.75, 1.2, fraction(any * 3.3)))
            }
        })
        return { rooms: flames.rooms, paint: ({ at }) => {
            const cover = soft ? float(0.0).toVar() : null
            const heat = float(-1.0).toVar()
            const { first, count } = flames.near(at)
            Loop(count, ({ i }) => {
                const item = first.add(i).toVar()
                const one = flames.read(item).toVar()
                const up = dot(at, one.xy).sub(one.z).mul(one.w).toVar()
                If(up.greaterThan(0.0).and(up.lessThan(1.0)), () => {
                    const two = flames.read(item, 1).toVar()
                    const bend = up.mul(up).mul(two.x).add(sin(up.mul(6.5).sub(two.y)).mul(up).mul(0.17))
                    const across = dot(at, vec2(one.y, one.x.negate())).mul(one.w).sub(bend)
                    const wide = up.mul(up.oneMinus()).sqrt().mul(up.oneMinus()).mul(two.z).max(0.001)
                    const off = abs(across).div(wide).toVar()
                    If(off.lessThan(soft ? 1.35 : 1.0), () => {
                        heat.assign(max(heat, soft ? off.mul(off).mul(0.4).add(up.mul(0.85)).oneMinus() : off.mul(0.75).oneMinus().sub(up.mul(0.65))))
                        cover?.assign(max(cover, smoothstep(0.65, 1.35, off).oneMinus().mul(smoothstep(0.78, 1.0, up).oneMinus()).mul(smoothstep(0.0, 0.1, up))))
                    })
                })
            })
            if (soft) return tone(heat.clamp(0.05, 1.0), FLAME, 0, cover)
            return tone(heat.greaterThan(-0.9).select(heat.add(0.4).clamp(0.05, 1.0), -1.0), FLAME, 0)
        } }
    }
    const blobs = source.list(1, (add, roots) => {
        roots.forEach(({ any }, i) => {
            const one = fraction(any * 7.3)
            const squat = i % 3 === 0
            const lean = source.gaze(gather(roots, i, blend(0.6, 0.2, one)))
            const life = source.clock(3, any)
            const full = room() * blend(0.26, 0.85, squat ? 0.35 + one * 0.55 : one * one)
            const size = full * (Math.sin(life * Math.PI) * 0.75 + 0.25) * ease(0, 0.06, life) * (1 - ease(0.8, 1, life)) * ease(0.06, 0.3, lean.short)
            // Under half a pixel, so no blob pops in or out
            if (size < Math.min(0.004, 1 / star.samples.value)) return
            const x = lean.x / lean.short
            const y = lean.y / lean.short
            const out = squat ? 0.62 : 0.9
            const root = lean.short ** 0.18 - 0.03
            const sunk = Math.max(root + full * 0.25 * out - 1, 0) * (1 - ease(0, 0.12, life))
            const aside = Math.sin((life + one) * 2 * Math.PI) * size * 0.2
            const height = Math.min(life * c.reach.value * (squat ? 0.16 : 0.72) + root - sunk, Math.sqrt((1 + c.reach.value - size * (squat ? 0.62 : 1)) ** 2 - aside ** 2))
            const place = { angle: Math.atan2(y, x), span: Math.asin(Math.min(1, size * 1.25 / height)), low: height - size, high: height + size * 1.05 }
            add(place, x * height - y * aside, y * height + x * aside, 1 / (size * size), squat ? 1.6 : 0)
        })
    })
    return { rooms: blobs.rooms, paint: ({ at, t }) => {
        const melt = float(0.0).toVar()
        const { first, count } = blobs.near(at)
        Loop(count, ({ i }) => {
            const one = blobs.read(first.add(i)).toVar()
            const from = at.sub(one.xy).toVar()
            const rise = dot(from, normalize(one.xy)).toVar()
            const fill = max(dot(from, from).add(rise.mul(rise).mul(one.w)).mul(one.z).oneMinus(), 0.0).toVar()
            melt.addAssign(fill.mul(fill))
        })
        // 0.12 is the skin, where two blobs join before they touch
        const heat = melt.sub(0.12).mul(1.15).toVar()
        if (soft) {
            // Never levels off, so a blob is round all the way in, and cools as it leaves the star
            const round = max(heat, 0.0).toVar()
            const skin = smoothstep(-0.06, 0.14, heat).mul(0.22).toVar()
            return tone(max(skin.add(round.div(round.add(0.4)).mul(0.86)).sub(max(t, 0.0).mul(0.16)), skin), HOT, 0.25)
        }
        If(heat.greaterThan(0.0), () => { heat.assign(heat.min(0.7).add(0.24)) })
        return tone(heat, HOT, 0.25)
    } }
}
export const bubbly = { style, front: [-0.35, null] }
