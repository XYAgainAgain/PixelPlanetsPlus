import { Vector3 } from 'three/webgpu'
import { Break, If, Loop, dot, float, int, select } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { cellVector, saltAt, type Table } from '../tables'
import { cellAt } from '../../star/pose'
import type { DeadShared, LookKnobs } from '../uniforms'

const LEVELS = 7
const CUTS = 2 ** LEVELS

type Seam = (offset: NF, span: NF, axis: NV3, phase: NF, level: NF) => NF
interface Tree {
    // Levels per cell, per octave, and a base
    readonly depth: readonly [number, number, number]
    readonly minPixels: number
    /* `middle` is the shard's direction, and `facet` is random, 0–1 */
    readonly leaf: (middle: Vector3, facet: Vector3) => readonly [number, number]
}
interface Shard { readonly axis: Vector3, readonly bias: number, readonly span: number, readonly phase: number, readonly middle: Vector3, readonly facet: Vector3 }

/* Node n's children are 2n and 2n + 1 */
export const createShatter = (u: DeadShared, k: LookKnobs, table: Table, { depth: [perCell, perOctave, least], minPixels, leaf }: Tree) => {
    let known = ''
    let shards: Shard[] = []
    const grow = (salt: number, depth: number, pixels: number): void => {
        shards = []
        const split = (node: number, level: number, middle: Vector3, previous: Vector3, span: number): void => {
            const [a, b, c, d] = cellAt(node, 5, 7, salt)
            const facet = cellVector(node, 11, 13, salt)
            const whole = level === LEVELS || (level >= 2 && (level + b * 1.7 > depth || span * pixels < minPixels * 2.83))
            const tilt = new Vector3(a, b, c).subScalar(0.4997)
            const axis = new Vector3().crossVectors(middle, previous).multiplyScalar(d).add(tilt).addScaledVector(middle, -tilt.dot(middle)).normalize()
            const bias = (a - 0.5) * span * 0.31
            shards[node] = { axis, bias, span: whole ? 0 : span, phase: c, middle, facet }
            if (whole) return
            for (const side of [-1, 1]) split(node * 2 + (side + 1) / 2, level + 1, middle.clone().addScaledVector(axis, side * span * 0.67 + bias * 0.6).normalize(), axis, span * 0.7071 - side * bias * 0.52)
        }
        split(1, 0, new Vector3(), new Vector3(), 2)
    }
    // Cuts (axis, bias), then shards (span or 0 when whole, phase, leaf)
    const rows = table(CUTS * 3, (rows) => {
        const [salt, depth, pixels] = [saltAt(u, 213), k.cells.value * perCell + k.octaves.value * perOctave + least, u.pixels.value]
        const key = [salt, depth, pixels].join()
        if (known !== key) { known = key; grow(salt, depth, pixels) }
        shards.forEach(({ axis, bias, span, phase, middle, facet }, node) => {
            if (node < CUTS) rows[node]!.set(...axis.toArray(), bias)
            rows[CUTS + node]!.set(span, phase, ...leaf(middle, facet))
        })
    })
    return (at: NV3, seam: Seam) => {
        const node = int(1).toVar()
        const shard = rows.element(node.add(CUTS)).toVar()
        Loop(LEVELS, ({ i }) => {
            If(shard.x.lessThanEqual(0.0), () => { Break() })
            const cut = rows.element(node).toVar()
            const off = seam(dot(at, cut.xyz).sub(cut.w).toVar(), shard.x, cut.xyz, shard.y, float(i).toVar())
            node.assign(node.mul(2).add(select(off.greaterThan(0), int(1), int(0))))
            shard.assign(rows.element(node.add(CUTS)))
        })
        return shard.zw
    }
}
