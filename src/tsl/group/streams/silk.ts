import { abs, clamp, exp, float, fract, max, select, sin, smoothstep, sqrt, vec2, vec4 } from 'three/tsl'
import type { NF, NV4 } from '../../common'
import { LAP, flowNoise } from '../../star/prominences/parts'
import type { StreamLook } from '../contract'
import { between, cooled, fallen, stepped, streaks } from '../paint'

const TAU = 2 * Math.PI

export default {
    half: (along, flow) => (0.05 + 0.11 * flow) * (1 - 0.5 * along),
    paint: ({ along, far, across, front, wide, facing, rank }, u) => {
        const { flow } = u
        const bow = across.mul(across).mul(along.oneMinus()).mul(0.48).toVar()
        const cells = fallen(far, u).add(bow).toVar()
        const line = streaks(cells, across, u).toVar()
        const tear = flowNoise(vec2(fallen(far, u, 1.1).add(bow), front.x.mul(6.0).add(front.y.mul(4.0)).add(120.0)), u.salt).sub(0.5).toVar()
        const fold = across.sub(sin(fract(cells.div(LAP / 4)).mul(TAU)).mul(0.25)).sub(0.1).div(0.34).toVar()
        const thread = smoothstep(0.02, 0.1, abs(line)).oneMinus()
        // The tip thins to a point, so the landing takes over. 0.8 art pixels keep it on one line.
        const fill = max(tear.mul(0.6).add(1.0).sub(smoothstep(0.8, 1.0, along).mul(0.8)), float(0.8).div(wide))
        const dense = float(1.0).sub(sqrt(facing.mul(facing).oneMinus()).div(fill)).toVar()
        const cool = cooled(along, line.add(tear.mul(0.3)), rank).toVar()
        const heat = sqrt(max(dense, 0.0)).mul(0.3).add(0.26).add(flow.mul(0.05)).add(exp(fold.mul(fold).negate()).mul(0.26)).add(line.mul(0.75)).add(tear.mul(0.45)).sub(thread.mul(0.16)).add(along.mul(0.08)).sub(cool.mul(0.16))
        return select(dense.greaterThan(rank.mul(0.3)), stepped(clamp(heat, 0.05, 1.0), rank, between(u, cool), 0.7), vec4(0.0)) as NV4
    },
    landing: (gone, off, { phase, laps }) => sin(fract(gone.mul(1.5).sub(off.mul(0.22)).sub(fract(phase.mul(laps)))).mul(TAU)).mul(0.16) as NF,
} satisfies StreamLook
