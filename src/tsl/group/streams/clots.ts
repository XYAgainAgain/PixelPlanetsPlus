import { clamp, exp, float, floor, length, max, mod, select, smoothstep, sqrt, step, uint, vec2, vec3, vec4 } from 'three/tsl'
import type { NF, NV4 } from '../../common'
import { flowNoise } from '../../star/prominences/parts'
import { hashCell } from '../../star/noise'
import type { StreamLook, StreamUniforms } from '../contract'
import { between, cooled, fallen, stepped, streaks } from '../paint'

// Blobs released per lap of the gas, about one a second
const DROPS = 4
// Speed at the root over the mean speed
const HEAVE = 0.45
// Cells between the soonest and the latest blob by the time they land; more than half lets two merge
const STRAY = 0.7

/* Blobs on the ribbon at once */
const countOf = ({ long }: StreamUniforms): NF => clamp(long.mul(1.65), 1.8, 6.0)
/* Where the train has got to: a blob in cell c is at the root when this is c, and `countOf` later at the disk */
const letGo = (u: StreamUniforms, beats: NF): NF => u.phase.oneMinus().mul(beats)
/* Share of the fall's time at `s` of its length; solves s = HEAVE·t + (1 − HEAVE)·t² */
const timeAt = (s: NF): NF => sqrt(s.mul(4 * (1 - HEAVE)).add(HEAVE * HEAVE)).sub(HEAVE).div(2 * (1 - HEAVE))
/* Cells wrap at `beats`, so the loop closes */
const dropIn = (cell: NF, beats: NF, { salt }: StreamUniforms): NV4 => hashCell(vec3(mod(cell, beats), 0.0, 0.0), uint(salt).add(uint(0x70007))) as NV4
/* Share of the ribbon's half-width; one in five is a big one */
const sizeOf = (h: NV4): NF => h.y.mul(0.34).add(0.42).add(step(0.8, h.y).mul(0.2))

export default {
    half: (along, flow) => (0.13 + 0.11 * flow) * (1 - 0.35 * along),
    paint: ({ along, far, front, wide, facing, rank }, u) => {
        const t = timeAt(clamp(far.div(u.long), 0.0, 1.0)).toVar()
        const beats = u.laps.mul(DROPS).toVar()
        const start = letGo(u, beats).toVar()
        const train = t.mul(countOf(u)).add(start).toVar()
        const cells = fallen(far, u).toVar()
        const tear = flowNoise(vec2(fallen(far, u, 1.1), front.x.mul(4.0).add(front.y.mul(3.0)).add(120.0)), u.salt).sub(0.5).toVar()
        const line = streaks(cells, front.x, u).toVar()

        const swell = float(0.0).toVar()
        for (let i = -1; i <= 1; i += 1) {
            const cell = floor(train).add(i).toVar()
            const h = dropIn(cell, beats, u).toVar()
            const off = train.sub(cell.add(0.5).add(h.x.sub(0.5).mul(STRAY).mul(t.mul(0.6).add(0.4)))).toVar()
            const long = select(off.greaterThan(0.0), float(0.17), sizeOf(h).mul(0.5).add(0.12))
            const away = off.div(long).toVar()
            swell.assign(max(swell, exp(away.mul(away).negate()).mul(sizeOf(h).mul(0.7).add(0.3))))
        }
        // How much of the ribbon's width the gas fills
        const fill = max(swell.mul(0.78).add(0.2).add(u.flow.mul(0.12)), smoothstep(0.0, 0.9, far).oneMinus()).add(tear.mul(0.7)).mul(smoothstep(0.8, 1.0, along).mul(0.75).oneMinus())
        const edge = sqrt(facing.mul(facing).oneMinus())
        // 0.8 art pixels keep the surges on one line
        const dense = float(1.0).sub(edge.div(max(fill, float(0.8).div(wide)))).toVar()
        const cool = cooled(along, line.add(tear.mul(0.3)), rank).toVar()
        const heat = sqrt(max(dense, 0.0)).mul(0.5).add(swell.mul(0.2)).add(line.mul(0.8)).add(tear.mul(0.4)).add(along.mul(0.12)).sub(cool.mul(0.16))
        return select(dense.greaterThan(rank.mul(0.4)), stepped(clamp(heat, 0.05, 1.0), rank, between(u, cool), 0.8), vec4(0.0)) as NV4
    },
    /* Each drop that lands runs down the band as a swell */
    landing: (gone, off, u) => {
        const beats = u.laps.mul(DROPS).toVar()
        const end = countOf(u).add(letGo(u, beats)).toVar()
        const swell = float(0.0).toVar()
        for (let i = 0; i < 2; i += 1) {
            const cell = floor(end).add(i).toVar()
            const h = dropIn(cell, beats, u).toVar()
            // Cells since its nose touched
            const since = cell.add(0.7).add(h.x.sub(0.5).mul(STRAY)).sub(end).toVar()
            const away = length(vec2(gone.sub(since.mul(0.75)).mul(3.6), off.mul(0.6)))
            swell.assign(max(swell, away.oneMinus().mul(smoothstep(0.0, 0.2, since)).mul(smoothstep(0.4, 1.0, since).oneMinus()).mul(sizeOf(h))))
        }
        return swell.mul(1.6).sub(0.25)
    },
} satisfies StreamLook
