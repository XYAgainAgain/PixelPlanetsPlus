import { atan, clamp, cos, fract, max, select, sin, smoothstep, vec2, vec4 } from 'three/tsl'
import type { NF, NV2, NV4 } from '../../common'
import { flowNoise } from '../../star/prominences/parts'
import type { StreamLook } from '../contract'
import { between, cooled, fallen, stepped, streaks } from '../paint'

const TAU = 2 * Math.PI

export default {
    half: (along, flow) => (0.09 + 0.12 * flow) * (1 - 0.35 * along),
    paint: ({ along, far, front, back, facing, rank, lean }, u) => {
        const { flow, phase, laps, salt } = u
        const cells = fallen(far, u).toVar()
        const turns = far.mul(along.mul(0.24).oneMinus()).mul(0.36).sub(fract(phase.mul(laps))).add(fract(salt.mul(0.381966))).mul(TAU).toVar()
        const tear = flowNoise(vec2(fallen(far, u, 0.8), front.x.mul(5.0).add(front.y.mul(4.0)).add(120.0)), salt).sub(0.5).toVar()
        const line = streaks(cells, front.x, u).toVar()
        // Gas fills the gaps at both ends, and end-on, where the strands pile up
        const full = max(max(smoothstep(0.0, 1.1, far).oneMinus(), smoothstep(0.7, 1.0, along).mul(0.8)), smoothstep(0.35, 0.8, lean).oneMinus()).toVar()
        const sway = sin(far.mul(1.7).add(salt)).mul(0.5).add(line.mul(1.6)).toVar()
        // 0–1: the gas here, from one thick strand and one thin one
        const dense = (skin: NV2): NF => {
            const turn = atan(skin.y, skin.x.add(1e-5)).sub(turns).add(sway).toVar()
            return max(cos(turn.mul(2.0)).mul(0.34).add(cos(turn.add(0.4)).mul(0.2)).add(0.46), full) as NF
        }
        const [near, away] = [dense(front).toVar(), dense(back).toVar()]
        const soft = smoothstep(0.0, 0.6, facing).toVar()
        // The tip thins to a point, so the landing takes over
        const room = rank.mul(0.5).add(0.26).sub(flow.mul(0.12)).sub(tear.mul(1.1)).add(smoothstep(0.8, 1.0, along).mul(facing.oneMinus()).mul(3.0)).toVar()
        const shown = near.mul(soft.mul(0.75).add(0.25)).greaterThan(room).toVar()
        const behind = away.mul(soft.mul(0.6).add(0.25)).greaterThan(room.add(0.12))
        const body = select(shown, near, away.mul(0.5)).toVar()
        const heat = body.mul(0.5).add(along.mul(0.12)).add(line.mul(0.9)).add(tear.mul(0.7)).add(soft.mul(0.2)).sub(select(shown, 0.0, 0.2)).toVar()
        const cool = cooled(along, line.add(tear.mul(0.3)), rank).toVar()
        return select(shown.or(behind), stepped(clamp(heat.sub(cool.mul(0.16)), 0.05, 1.0), rank, between(u, cool), 0.8), vec4(0.0)) as NV4
    },
    /* The strands run on as lanes */
    landing: (gone, off, { phase, laps }) => sin(off.mul(0.9).add(gone.mul(1.2)).sub(fract(phase.mul(laps))).mul(TAU)).mul(0.2) as NF,
} satisfies StreamLook
