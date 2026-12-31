import { If, float, floor, fract, max, mix, vec2, vec4 } from 'three/tsl'
import type { NF, NV4 } from '../common'
import { LAP, flowNoise } from '../star/prominences/parts'
import type { StreamUniforms } from './contract'
import { paletteAt } from '../ring/common'
import { HOT } from '../star/corona/parts'

/* The slots of a glow, hottest first */
export const HEAT = HOT
/* The first `count` of them, from the donor's to the receiver's */
export const between = ({ donor, receiver }: StreamUniforms, cool: NF, count = HEAT.length): readonly NV4[] => HEAT.slice(0, count).map((slot) => mix(donor[slot]!, receiver[slot]!, cool) as unknown as NV4)
/* flatten (corona/parts.ts) for any colors: heat 1 is the first, 0 a hole, `hatch` the dithered share of a step */
export const stepped = (heat: NF, rank: NF, colors: readonly NV4[], hatch = 0.5): NV4 => {
    const step = floor(float(1.0).sub(heat).mul(colors.length).add(rank.mul(hatch))).toVar()
    const out = paletteAt(colors, step)
    If(step.greaterThanEqual(colors.length), () => { out.assign(vec4(0.0)) })
    return out
}

// Noise cells per donor radius at the point, where the gas is slowest
const CELLS = 1.6
/* How far the gas has come, in noise cells: `far` is in donor radii, and the gas speeds up as it falls. For finer cells pass `grain`: `flowNoise` repeats after LAP cells, so scaling the result would open the loop. */
export const fallen = (far: NF, { long, phase, laps }: StreamUniforms, grain = 1): NF =>
    far.mul(float(1.0).sub(far.div(long).mul(0.36))).mul(CELLS * grain).sub(fract(phase.mul(max(floor(laps.mul(CELLS * grain / 4).add(0.5)), 1.0))).mul(LAP)).add(LAP * 64)
/* −0.5 to 0.5. The stream and its landing share these streaks, so they run on from one into the other. */
export const streaks = (cells: NF, across: NF, { salt }: StreamUniforms): NF => flowNoise(vec2(cells, across.mul(2.6).add(40.0)), salt).sub(0.5) as NF
/* 1 where the gas wears the receiver's colors. `on`: 0 at the donor's point, 1 at the landing, and past 1 along the disk. */
export const cooled = (on: NF, line: NF, rank: NF): NF => on.add(line.mul(2.6).mul(on.smoothstep(0.15, 0.7))).add(rank.mul(0.2)).smoothstep(0.88, 0.8801) as NF
