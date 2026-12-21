import type { Node } from 'three/webgpu'
import { Fn, abs, float, floor, fract, int, log, max, mix, uint, uniform, vec2 } from 'three/tsl'
import type { NF, NV2 } from '../common'

type NU = Node<'uint'>

/* Two values 0–1 from whole numbers. Integer math, so every browser and backend gets the same ones. */
const hashPair = Fn(([a, b, salt]: [NF, NF, NU]) => {
    const h = uint(int(a)).mul(uint(0x9E3779B1)).bitXor(uint(int(b)).mul(uint(0x85EBCA77))).bitXor(salt.mul(uint(0xC2B2AE3D))).toVar()
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2C1B3C6D)))
    h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297A2D39)))
    h.assign(h.bitXor(h.shiftRight(uint(15))))
    return vec2(float(h.shiftRight(uint(16))), float(h.bitAnd(uint(0xFFFF)))).div(65536)
}).setLayout({
    name: 'ringHash', type: 'vec2',
    inputs: [{ name: 'a', type: 'float' }, { name: 'b', type: 'float' }, { name: 'salt', type: 'uint' }],
})

/* Each cell turns into the one `shift` cells on. Values sit on a circle, so their spread never narrows halfway. */
const driftPair = Fn(([index, column, count, shift, phase, salt]: [NF, NF, NF, NF, NF, NU]) => {
    // The half keeps a division that lands just under a whole number from wrapping one cell early.
    const wrap = (j: NF): NF => j.sub(count.mul(floor(j.add(0.5).div(count))))
    const from = hashPair(index, wrap(column), salt).toVar()
    const to = hashPair(index, wrap(column.add(shift)), salt)
    return fract(from.add(fract(to.sub(from).add(0.5)).sub(0.5).mul(phase)))
}).setLayout({
    name: 'ringDrift', type: 'vec2',
    inputs: [
        { name: 'index', type: 'float' }, { name: 'column', type: 'float' }, { name: 'count', type: 'float' },
        { name: 'shift', type: 'float' }, { name: 'phase', type: 'float' }, { name: 'salt', type: 'uint' },
    ],
})

export const createFieldUniforms = () => ({
    seed: uniform(1, 'uint'),
    // 0–1 is one loop.
    phase: uniform(0),
    // Planet widths
    inner: uniform(0.7),
    // Turns per loop of the inner edge
    turns: uniform(0),
})
export type FieldUniforms = ReturnType<typeof createFieldUniforms>

/* One circle of cells around the planet. */
export interface Row {
    index: NF
    count: NF
    shift: NF
    // Position along the circle in cells
    along: NF
    radius: NF
}

// Even on both ends, so a value that wraps around the circle doesn't jump. Any whole turns drop out.
export const bounce = (value: NF): NF => abs(fract(value).mul(2.0).sub(1.0))
const bouncePair = (value: NV2): NV2 => abs(value.mul(2.0).sub(1.0))
export const ease = (f: NF): NF => f.mul(f).mul(float(3.0).sub(f.mul(2.0)))

/* Noise laid out on the ring itself. `rigid` turns every circle together at this many turns per loop. */
export const createField = (u: FieldUniforms, turn: NF, rigid: NF | null = null) => {
    const salted = (salt: number): NU => u.seed.add(uint(salt))
    const rate = (radius: NF): NF => rigid ?? u.turns.mul(u.inner).div(radius)

    // Rows that share a radius can carry different indexes by passing where they are.
    const row = (index: NF, cell: NF, aspect: number | NF, salt: number, at?: NF): Row => {
        const line = at ? floor(at.sub(u.inner).div(cell)) : index
        const radius = max(u.inner.add(line.add(0.5).mul(cell)), 0.05).toVar()
        const count = max(floor(radius.mul(2 * Math.PI).div(cell.mul(aspect)).add(0.5)), 3.0).toVar()
        const shift = floor(rate(radius).mul(count).add(0.5)).toVar()
        // Golden-ratio steps keep neighboring circles' cells out of line.
        const start = fract(index.mul(0.618034).add(salt * 0.377))
        return { index, count, shift, radius, along: turn.add(start).mul(count).sub(shift.mul(u.phase)).toVar() }
    }
    const cellOf = ({ index, count, shift }: Row, column: NF, salt: number): NV2 =>
        driftPair(index, column, count, shift, u.phase, salted(salt))

    /* Two smooth noises, 0–1. Cells are `cell` planet widths across and `aspect` times as long. */
    const smooth = (from: NF, cell: NF, aspect: number | NF, salt: number, lift: NF | null = null): NV2 => {
        // A slant through the ring's height, or a thick ring would show the pattern as upright columns.
        const way = salt % 20 === 0 ? 1 : -1
        const radius = lift ? from.add(lift.mul(way * 0.8)).toVar() : from
        const slip = lift ? lift.mul(way * 0.9 / (2 * Math.PI)).div(from).toVar() : null
        const at = radius.sub(u.inner).div(cell).sub(0.5).toVar()
        const index = floor(at).toVar()
        const line = (which: NF): NV2 => {
            const circle = row(which, cell, aspect, salt)
            const along = (slip ? circle.along.add(slip.mul(circle.count)) : circle.along).sub(0.5).toVar()
            const column = floor(along).toVar()
            return mix(bouncePair(cellOf(circle, column, salt + 1)), bouncePair(cellOf(circle, column.add(1.0), salt + 1)), ease(fract(along)))
        }
        return mix(line(index), line(index.add(1.0)), ease(fract(at))).toVar()
    }

    /* One smooth noise around the planet, the same at every radius, with `count` cells. */
    const around = (count: number, salt: number): NF => {
        const cells = float(count)
        const shift = floor(rate(u.inner).mul(cells).add(0.5)).toVar()
        const circle: Row = { index: float(-9.0), count: cells, shift, radius: u.inner, along: turn.mul(cells).sub(shift.mul(u.phase)) }
        const along = circle.along.toVar()
        const column = floor(along).toVar()
        return mix(bounce(cellOf(circle, column, salt).x), bounce(cellOf(circle, column.add(1.0), salt).x), ease(fract(along))).toVar()
    }

    /* Two smooth noises, 0–1, aligned to a trailing spiral with a fixed azimuthal count so streaks stay unbroken across radius. */
    const spiral = (radius: NF, slant: NF, acrossCell: NF, alongCell: NF, midRadius: NF, salt: number, lift: NF | null = null): NV2 => {
        const r = lift ? max(radius.add(lift.mul(0.35)), 0.05).toVar() : radius
        const count = max(floor(midRadius.mul(2 * Math.PI).div(acrossCell).add(0.5)), 6.0).toVar()
        const shift = floor(rate(midRadius).mul(count).add(0.5)).toVar()
        const colF = turn.add(slant.mul(log(max(r, 0.05).div(max(u.inner, 0.05))))).mul(count).sub(shift.mul(u.phase)).sub(0.5).toVar()
        const rowF = r.sub(u.inner).div(alongCell).sub(0.5).toVar()
        const col = floor(colF).toVar()
        const rowIdx = floor(rowF).toVar()
        const fc = ease(fract(colF)).toVar()
        const fr = ease(fract(rowF)).toVar()
        const s = salted(salt)
        const sample = (ri: NF, ci: NF): NV2 => bouncePair(driftPair(ri, ci, count, shift, u.phase, s))
        const low = mix(sample(rowIdx, col), sample(rowIdx, col.add(1.0)), fc)
        const high = mix(sample(rowIdx.add(1.0), col), sample(rowIdx.add(1.0), col.add(1.0)), fc)
        return mix(low, high, fr).toVar()
    }

    /* Two values that only change from ringlet to ringlet. */
    const ringlet = (index: NF, salt: number): NV2 => hashPair(index, float(-3.0), salted(salt))

    return { row, cellOf, smooth, around, spiral, ringlet }
}
export type Field = ReturnType<typeof createField>
