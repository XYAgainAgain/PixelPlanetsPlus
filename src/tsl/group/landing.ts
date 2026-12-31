import { If, abs, atan, clamp, float, length, mix, select, smoothstep, vec2, vec4 } from 'three/tsl'
import type { NF, NV2, NV4 } from '../common'
import { flowNoise } from '../star/prominences/parts'
import type { StreamLook, StreamUniforms } from './contract'
import { between, cooled, fallen, stepped, streaks } from './paint'

// Radians along the disk
export const SWEEP = 1.7

/* Where the gas joins the disk: its streaks run on with the turn, cool, and dither out. `disk`: the pixel's place on it, in receiver radii, x toward the landing, y a quarter turn on. */
export const paintLanding = (disk: NV2, rank: NF, u: StreamUniforms, extra: StreamLook['landing']): NV4 => {
    const out = vec4(0.0).toVar()
    const round = length(disk).toVar()
    const turn = atan(disk.y, disk.x.add(1e-5)).toVar()
    const gone = turn.div(SWEEP).toVar()
    const wide = mix(u.mouth, float(0.24), smoothstep(0.0, 0.6, gone))
    const off = round.sub(mix(float(0.97), float(1.2), smoothstep(0.0, 0.5, gone))).div(wide).toVar()
    const fade = select(gone.greaterThan(0.0), gone.oneMinus(), gone.mul(9.0).add(1.0)).toVar()
    If(abs(off).lessThan(1.9).and(fade.greaterThan(0.0)), () => {
        const cells = fallen(u.long, u).add(turn.mul(1.4)).toVar()
        const line = streaks(cells, off, u).toVar()
        const thread = flowNoise(vec2(cells.mul(2.0), round.mul(34.0).add(90.0)), u.salt).sub(0.5).toVar()
        const thinning = clamp(gone, 0.0, 1.0).toVar()
        const heat = fade.mul(0.95).add(line.mul(0.7)).add(thread.mul(thinning.mul(0.9).add(0.35))).add(extra(gone, off, u)).sub(off.mul(off).mul(0.36)).toVar()
        const cool = cooled(thinning.mul(0.9).add(0.92), line.add(thread.mul(0.5)), rank)
        out.assign(stepped(heat, rank, between(u, cool, 4), 0.8))
    })
    return out
}
