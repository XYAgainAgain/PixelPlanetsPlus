/* Unlike createField in ring/noise.ts, the shift splits into whole cells and a part, so phase 1 is phase 0 to the bit */
import type { Node } from 'three/webgpu'
import { abs, floor, fract, max, mix, uint, uniform } from 'three/tsl'
import type { NF, NV2 } from '../common'
import { driftPair, ease } from '../ring/noise'

type NU = Node<'uint'>

export const createFieldUniforms = () => ({
    seed: uniform(1, 'uint'),
    phase: uniform(0),
    // Host radii
    inner: uniform(1.4),
    // Turns per loop of the inner edge
    turns: uniform(0),
    armTurns: uniform(0),
    // Turns per e-fold of radius
    winding: uniform(0.7),
})
export type FieldUniforms = ReturnType<typeof createFieldUniforms>

const bouncePair = (value: NV2): NV2 => abs(value.mul(2.0).sub(1.0))

export const createField = (u: FieldUniforms, turn: NF) => {
    const salted = (salt: number): NU => u.seed.add(uint(salt))

    /* A row of `count` cells that moves `shift` whole cells per loop. `along` is in cells. */
    const line = (index: NF, count: NF, shift: NF, along: NF, salt: NU): NV2 => {
        const moved = shift.mul(u.phase).toVar()
        const whole = floor(moved).toVar()
        const at = along.sub(moved.sub(whole)).sub(0.5).toVar()
        const column = floor(at).toVar()
        const cell = (step: number): NV2 => bouncePair(driftPair(index, column.sub(whole).add(step), count, shift, u.phase, salt))
        return mix(cell(0), cell(1), ease(fract(at)))
    }

    /* Two noises, 0–1. Cells are `cell` host radii across and `aspect` times as long. */
    const smooth = (from: NF, cell: NF, aspect: number, salt: number, lift: NF): NV2 => {
        const way = salt % 20 === 0 ? 1 : -1
        const radius = max(from.add(lift.mul(way * 0.8)), 0.05).toVar()
        const slip = lift.mul(way * 0.9 / (2 * Math.PI)).div(from)
        const at = radius.sub(u.inner).div(cell).sub(0.5).toVar()
        const index = floor(at).toVar()
        const row = (step: number): NV2 => {
            const which = index.add(step).toVar()
            const middle = max(u.inner.add(which.add(0.5).mul(cell)), 0.05).toVar()
            const count = max(floor(middle.mul(2 * Math.PI).div(cell.mul(aspect)).add(0.5)), 3.0).toVar()
            const shift = floor(u.turns.mul(u.inner).div(middle).mul(count).add(0.5)).toVar()
            const start = fract(which.mul(0.618034).add(salt * 0.377))
            return line(which, count, shift, turn.add(slip).add(start).mul(count), salted(salt + 1))
        }
        return mix(row(0), row(1), ease(fract(at))).toVar()
    }
    return { smooth }
}
