import { float, max, mix, smoothstep, sqrt, uint, vec3 } from 'three/tsl'
import { askew, solidNoise } from '../../star/noise'
import { ease } from '../../star/prominences/growth'
import type { NF } from '../../common'
import type { NovaLook } from '../contract'
import { HEAT, stepped } from '../paint'

const shellAt = (age: number, star: number): number => star + (0.97 - star) * (1 - (1 - age) ** 2)

export default {
    reach: 1,
    shell: shellAt,
    edge: (age, star) => shellAt(age, star) * 1.01,
    flash: (age) => ease(0, 0.16, age) * (1 - ease(0.25, 0.8, age)),
    paint: ({ at, far, rank }, { age, star, salt, colors }, front) => {
        const grown = float(1.0).sub(float(1.0).sub(age).mul(float(1.0).sub(age))).toVar()
        const shell = mix(star, 0.97, grown).toVar()
        const inside = far.div(shell).toVar()
        const deep = sqrt(max(float(1.0).sub(inside.mul(inside)), 0.0)).toVar()
        const lumps = solidNoise(askew(vec3(at.div(shell).mul(3.2), deep.mul(front ? 3.2 : -3.2))), uint(salt)) as NF
        const rim = smoothstep(0.55, 0.96, inside).mul(0.95).sub(0.3)
        const heat = rim.add(lumps.sub(0.5).mul(0.9)).add(smoothstep(0.0, 0.16, age).mul(0.42)).sub(smoothstep(0.3, 1.0, age).mul(1.35)).sub(smoothstep(0.0, 0.03, age).oneMinus().mul(1.2))
        return stepped(inside.lessThan(1.0).select(heat, -1.0), rank, HEAT.map((slot) => colors[slot]!), 0.7)
    },
} satisfies NovaLook
