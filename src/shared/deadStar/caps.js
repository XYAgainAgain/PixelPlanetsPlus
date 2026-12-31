import { clamp, dot, float, length, max, min, sin, smoothstep, vec2, vec3 } from 'three/tsl'
import { salted, swing } from '../star/parts.js'
import { POLE, cellAt, cross, dot as dotOf, plus, saltAt, scaled, unit } from './numbers.js'
import { beat } from './parts.js'

/* The oval's middle and long axis, the crescent's, and the axis across both */
const fill = (rows, { seed }) => {
    const east = unit([POLE[1], -POLE[0], 0])
    const spin = cellAt(4, 5, 6, saltAt(seed, 230))[0] * 2 * Math.PI
    const long = plus(scaled(east, Math.cos(spin)), cross(POLE, east), Math.sin(spin))
    const top = unit(plus(POLE, long, -0.4))
    const foot = unit(plus(scaled(long, 0.75), POLE, -1))
    const beside = (from) => unit(plus(long, from, -dotOf(long, from)))
    ;[top, beside(top), foot, beside(foot), cross(POLE, long)].forEach((axis, i) => { rows[i].set(...axis, 0) })
}

/* After NICER's maps of PSR J0030+0451 */
const look = (at, seed, k, _samples, time, rows) => {
    const [crown, flat, seat, out, wide] = [0, 1, 2, 3, 4].map((i) => rows.element(i).xyz)
    const size = min(k.hot.mul(float(1.15).sub(k.hot.mul(0.45))).add(0.05).mul(float(1.7).div(k.cells)), 0.56).toVar()

    const up = dot(at, vec3(...POLE)).toVar()
    const [behind, under] = [max(dot(at, crown).negate(), 0.0).toVar(), max(dot(at, seat).negate(), 0.0).toVar()]
    const oval = length(vec2(dot(at, flat).mul(1.3), dot(at, wide).mul(0.72))).sub(size).add(behind.mul(behind).mul(8.0))
    const place = vec2(dot(at, out), dot(at, wide)).toVar()
    const outer = length(place).sub(size.mul(1.45))
    const bite = length(place.add(vec2(size.mul(0.65), 0.0))).sub(size.mul(1.25))
    const crescent = max(outer, bite.negate()).add(under.mul(under).mul(8.0))

    const gap = vec2(oval, crescent).toVar()
    const hot = smoothstep(-0.03, 0.05, min(gap.x, gap.y)).oneMinus()
    const near = clamp(vec2(1.0).sub(gap.mul(2.6)), 0.0, 1.0).toVar()
    const warm = min(dot(near, near), 1.0).toVar()
    const bent = swing(at.mul(1.3), salted(seed, 231)).mul(1.5)
    const flow = up.mul(k.cells).mul(2.7).add(bent).sub(beat(time, 1)).toVar()
    const band = sin(flow.add(sin(flow).mul(0.7)))
    const glint = smoothstep(0.82, 1.0, sin(flow.sub(0.5)))
    const fine = clamp(float(k.octaves).sub(3.0).mul(0.35), 0.0, 1.0).mul(0.15)
    const shown = smoothstep(0.0, 0.06, k.hot)
    return { heat: hot.mul(0.55).add(warm.mul(0.16)).mul(shown).add(band.mul(0.13)).add(sin(flow.mul(3.0)).mul(fine)).add(glint.mul(0.14).mul(warm.mul(shown).oneMinus())).add(0.27) }
}

export const caps = /*@__PURE__*/ Object.assign(look, { rows: 5, fill })
