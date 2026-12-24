import { abs, cross, dot, float, fract, max, min, normalize, select, sin, smoothstep, vec3 } from 'three/tsl'
import type { NF } from '../../common'
import { beat, hotSpots, shockAt } from './parts'
import type { Crust } from './contract'
import { createShatter } from './shatter'

const tooth = (x: NF) => abs(fract(x).sub(0.5)).sub(0.25)

export const plates: Crust = (u, k, table) => {
    const shatter = createShatter(u, k, table, { depth: [0.88, 0.43, 1.15], minPixels: 4, leaf: (_, { x, y }) => [x, y] })
    return (at) => {
        const shock = shockAt(at, u).toVar()
        const rupture = shock.x.mul(0.7).add(shock.y.mul(1.25)).toVar()
        const time = beat(u, 1).toVar()
        const pixel = float(2).div(u.pixels).min(0.16).toVar()
        const line = float(0).toVar()
        const lip = float(0).toVar()
        const bank = float(1).toVar()
        const facet = shatter(at, (offset, span, axis, phase) => {
            const along = normalize(cross(axis, vec3(0.37, 0.82, -0.44))).toVar()
            const distance = dot(at, along).toVar()
            const run = distance.mul(4.7).div(span.add(0.44))
            const bend = tooth(distance.mul(2.7).add(phase)).mul(0.115)
                .add(tooth(distance.mul(7.3).sub(phase)).mul(0.042))
            const torn = offset.add(bend).toVar()
            const gap = abs(torn).toVar()
            bank.assign(min(bank, gap))
            const laps = select(phase.greaterThan(0.68), 2.0, 1.0)
            const pulse = sin(time.mul(laps).add(phase.mul(2 * Math.PI)).add(run)).toVar()
            const split = k.open.mul(1.4).add(pulse.mul(0.46)).sub(0.47).add(rupture).clamp(0, 1.5).toVar()
            const width = span.mul(0.037).add(0.027).mul(split).add(pixel.mul(0.46)).toVar()
            const share = gap.div(width).toVar()
            const open = smoothstep(0.01, 0.27, split).toVar()
            const fire = open.mul(smoothstep(0.48, 1.24, share).oneMinus())
            const core = smoothstep(0.24, 0.88, split).mul(smoothstep(0.1, 0.78, share).oneMinus())
            line.assign(max(line, fire.mul(0.51).add(core.mul(0.49))))
            lip.assign(max(lip, smoothstep(0.85, 1.65, share).oneMinus().mul(open).mul(0.68)))
            return torn
        })
        const cap = hotSpots(at, k).mul(facet.y.mul(0.24).add(0.32))
            .mul(smoothstep(0, 0.085, bank).mul(0.46).add(0.54))
        return {
            heat: facet.x.mul(0.23).add(0.17).add(cap).add(shock.x.mul(0.24)),
            line,
            dark: lip,
        }
    }
}
