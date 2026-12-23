import { If, Loop, abs, dot, float, length, max, min, mix, smoothstep, vec4 } from 'three/tsl'
import type { NV4 } from '../../common'
import { DARK, DUST, blend, createStream, ease, flatten, unbox, wrap, type Place, type Style } from './parts'
import { askew, salted, swing } from '../noise'

const PUFFS = 20
const ARCS = 5
// The most the lumps can swell a puff
const SWELL = 1.5

export const soot: Style = (source, front) => {
    const { u, c } = source
    const stream = createStream(source, 6.5, 0.6, 1, 1)
    const tornAt = source.orbit(1, 0.4)
    const puffs = source.list(2, (add, roots) => {
        roots.slice(0, PUFFS).forEach(({ any, ...root }, i) => {
            const lean = source.gaze(root)
            const life = source.clock(1, any)
            const seen = i % 4 === 0 ? 0.7 : ease(0.5, 0.8, lean.short)
            const size = Math.min(c.reach.value, 1) * (life * 0.36 + 0.22) * ease(0, 0.08, life) * (1 - ease(0.65, 1, life)) * seen
            if (size < 0.004) return
            const far = size * SWELL
            const height = Math.min(1 + life * c.reach.value * 0.7, (1 + c.reach.value - far) / lean.short)
            const middle = lean.short * height
            // × 3, so a puff comes out whole while still close to the edge
            const near = lean.z * height * 3
            if (front ? near < -far : near > 0) return
            const room = { angle: Math.atan2(lean.y, lean.x), span: far < middle ? Math.asin(far / middle) : Math.PI, low: Math.max(0, middle - far), high: middle + far }
            add(room, lean.x * height, lean.y * height, 1 / size, near, lean.x, lean.y)
        })
    })
    const shells = front ? null : source.list(2, (add, roots) => {
        roots.slice(PUFFS, PUFFS + ARCS).forEach(({ any, ...root }) => {
            const lean = source.gaze(root)
            const life = source.clock(1, any)
            const reach = c.reach.value
            const one = wrap(any * 7.9)
            const span = blend(0.35, 1.0, one)
            const thick = Math.min(reach, 1) * blend(0.1, 0.17, wrap(any * 3.7)) * Math.sin(life * Math.PI) ** 0.5 * ease(0.1, 0.4, lean.short)
            if (thick < 0.004) return
            const x = lean.x / lean.short
            const y = lean.y / lean.short
            const aside = (wrap(any * 11.3) - 0.5) * 0.8 * Math.min(reach, 1)
            const wide = 1 + reach * blend(0.06, 0.62, life)
            add({ angle: Math.atan2(y, x), span: span + 0.35, low: 0.95, high: 1 + reach }, x, y, -y * aside, x * aside, wide, 1 / thick, Math.cos(span))
        })
    })
    const paint = (place: Place): NV4 => {
        const { at, t, rank, lap: torn } = place
        const cover = float(0.0).toVar()
        const skin = front ? max(dot(at, at).oneMinus(), 0.0).sqrt().toVar() : null
        const lit = float(0.0).toVar()
        const { first, count } = puffs.near(at)
        const closest = float(9.0).toVar()
        Loop(count, ({ i }) => {
            const one = puffs.read(first.add(i)).toVar()
            closest.assign(min(closest, length(at.sub(one.xy)).mul(one.z)))
        })
        const dust = float(-1.0).toVar()
        if (shells) {
            const { first: from, count: some } = shells.near(at)
            Loop(some, ({ i }) => {
                const item = from.add(i).toVar()
                const one = shells.read(item).toVar()
                const two = shells.read(item, 1).toVar()
                const out = at.sub(one.zw).toVar()
                const far = length(out).toVar()
                const share = dot(out, one.xy).div(far).sub(two.z).div(two.z.oneMinus())
                dust.assign(max(dust, smoothstep(0.0, 0.45, share).sub(abs(far.sub(two.x)).mul(two.y))))
            })
        }
        const lumps = float(0.0).toVar()
        If(closest.lessThan(SWELL).or(dust.greaterThan(-0.5)), () => {
            const spot = unbox(stream(place)).toVar()
            const coarse = abs(swing(spot, salted(u, 68)))
            const fine = abs(swing(askew(spot).mul(2.3), salted(u, 78)))
            lumps.assign(coarse.mul(0.78).add(fine.mul(0.22)).sub(0.33))
        })
        If(closest.lessThan(SWELL), () => {
            Loop(count, ({ i }) => {
                const item = first.add(i).toVar()
                const one = puffs.read(item).toVar()
                const from = at.sub(one.xy).mul(one.z).toVar()
                // Whole puffs overlap in a fixed order, so no straight border forms between two
                const off = length(from).sub(lumps.mul(0.75))
                If((skin ? off.add(max(skin.sub(one.w), 0.0).mul(one.z)) : off).lessThan(1.0), () => {
                    cover.assign(1.0)
                    lit.assign(dot(from, puffs.read(item, 1).xy).mul(-0.42).add(lumps.mul(0.75)))
                })
            })
        })
        const out = vec4(0.0).toVar()
        If(cover.greaterThan(0.0), () => {
            out.assign(flatten(u, max(lit.add(0.5), 0.05), rank, DARK, 0.4))
        })
        if (!front) {
            If(cover.lessThan(0.5), () => {
                const blaze = mix(0.45, 1.05, c.strength).add(c.pulse.mul(0.1)).toVar()
                const ember = t.max(0.0).mul(3.2).oneMinus().add(torn.mul(1.5)).sub(0.38).mul(blaze)
                const shell = dust.add(lumps.mul(0.9)).mul(blaze).mul(0.95)
                out.assign(flatten(u, max(ember, shell).sub(smoothstep(0.85, 1.0, t)), rank, DUST))
            })
        }
        return out
    }
    return front ? { paint, rooms: puffs.rooms, only: (at) => puffs.near(at).count.greaterThan(0) }
        : { paint, lap: (rim) => swing(rim.mul(1.9).add(tornAt), salted(u, 69)).mul(0.7).add(swing(rim.mul(7.0).sub(tornAt), salted(u, 75)).mul(0.2)) }
}
