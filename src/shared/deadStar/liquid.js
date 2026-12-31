import { clamp, cos, dot, float, length, max, sin, smoothstep, vec2, vec3 } from 'three/tsl'
import { salted, swing } from '../star/parts.js'
import { POLE } from './numbers.js'
import { beat, hotSpots } from './parts.js'

/* `from` is radians past the crest */
const around = (way, from) => dot(way, vec2(Math.cos(from), Math.sin(from)))

export const liquid = (at, seed, k, _samples, time) => {
    const a = dot(at, vec3(POLE[1], -POLE[0], 0.0)).toVar()
    // The pole crossed with a's axis
    const b = at.z.negate().toVar()
    const bent = swing(at.mul(1.4), salted(seed, 240)).mul(1.5)
    const twist = dot(at, vec3(...POLE)).mul(k.cells).mul(1.5).add(bent).sub(beat(time, 1)).toVar()
    // The longitude doubled as a vector, which has no seam
    const double = vec2(a.mul(a).sub(b.mul(b)), a.mul(b).mul(2.0)).toVar()
    const thick = length(double).toVar()
    const [c, s] = [cos(twist).toVar(), sin(twist).toVar()]
    const way = vec2(double.x.mul(c).sub(double.y.mul(s)), double.x.mul(s).add(double.y.mul(c))).div(max(thick, 0.001)).toVar()

    const cap = hotSpots(at, k).toVar()
    const body = smoothstep(-0.25, 0.6, way.x).mul(0.2)
    const shine = smoothstep(0.76, 1.0, around(way, 0.55)).mul(0.33)
    const faint = smoothstep(0.86, 1.0, around(way, 3.7)).mul(0.16)
    const fine = smoothstep(0.35, 0.5, way.x.mul(way.y)).mul(clamp(float(k.octaves).sub(3.0).mul(0.35), 0.0, 1.0)).mul(0.28)
    const groove = smoothstep(0.8, 0.98, around(way, -1.5)).mul(0.2)
    return { heat: body.add(shine).add(faint).add(fine).sub(groove).mul(cap.oneMinus()).mul(smoothstep(0.0, 0.12, thick)).add(cap.mul(0.7)).add(0.2) }
}
