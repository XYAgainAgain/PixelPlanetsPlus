import { Vector3, type Vector4 } from 'three/webgpu'
import { clamp, dot, float, length, max, min, sin, smoothstep, vec2, vec3 } from 'three/tsl'
import type { NV3 } from '../../common'
import { cellAt } from '../../star/pose'
import { POLE } from '../pose'
import { saltAt } from '../tables'
import { beat, salted, swing } from './parts'
import type { Neutron } from './contract'

/* After NICER's maps of PSR J0030+0451 */
export const caps: Neutron = (u, k, table) => {
    const axes = table(5, ([crown, flat, seat, out, wide]) => {
        const pole = new Vector3(...POLE)
        const east = new Vector3(pole.y, -pole.x, 0).normalize()
        const spin = cellAt(4, 5, 6, saltAt(u, 230))[0] * 2 * Math.PI
        const long = east.clone().multiplyScalar(Math.cos(spin)).addScaledVector(new Vector3().crossVectors(pole, east), Math.sin(spin))
        const top = pole.clone().addScaledVector(long, -0.4).normalize()
        const foot = long.clone().multiplyScalar(0.75).sub(pole).normalize()
        const beside = (from: Vector3): Vector3 => long.clone().addScaledVector(from, -long.dot(from)).normalize()
        ;[[crown, top], [flat, beside(top)], [seat, foot], [out, beside(foot)], [wide, new Vector3().crossVectors(pole, long)]].forEach(([row, axis]) => { (row as Vector4).set(...(axis as Vector3).toArray(), 0) })
    })
    return (at) => {
        const [crown, flat, seat, out, wide] = [0, 1, 2, 3, 4].map((i) => axes.element(i).xyz) as [NV3, NV3, NV3, NV3, NV3]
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
        const bent = swing(at.mul(1.3), salted(u, 231)).mul(1.5)
        const flow = up.mul(k.cells).mul(2.7).add(bent).sub(beat(u, 1)).toVar()
        const band = sin(flow.add(sin(flow).mul(0.7)))
        const glint = smoothstep(0.82, 1.0, sin(flow.sub(0.5)))
        const fine = clamp(float(k.octaves).sub(3.0).mul(0.35), 0.0, 1.0).mul(0.15)
        const shown = smoothstep(0.0, 0.06, k.hot)
        return { heat: hot.mul(0.55).add(warm.mul(0.16)).mul(shown).add(band.mul(0.13)).add(sin(flow.mul(3.0)).mul(fine)).add(glint.mul(0.14).mul(warm.mul(shown).oneMinus())).add(0.27) }
    }
}
