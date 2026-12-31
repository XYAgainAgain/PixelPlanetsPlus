import { Break, If, Loop, dot, float, int, select } from 'three/tsl'
import { cellAt, cellVector, cross, dot as dotOf, plus, saltAt, scaled, shifted, unit } from './numbers.js'

const LEVELS = 7
const CUTS = 2 ** LEVELS
export const SHATTER_ROWS = CUTS * 3

/* Node n's children are 2n and 2n + 1 */
const grow = (salt, depth, samples, minPixels) => {
    const shards = []
    const split = (node, level, middle, previous, span) => {
        const [a, b, c, d] = cellAt(node, 5, 7, salt)
        const facet = cellVector(node, 11, 13, salt)
        const whole = level === LEVELS || (level >= 2 && (level + b * 1.7 > depth || span * samples < minPixels * 2.83))
        const tilt = shifted([a, b, c], -0.4997)
        const axis = unit(plus(plus(scaled(cross(middle, previous), d), tilt), middle, -dotOf(tilt, middle)))
        const bias = (a - 0.5) * span * 0.31
        shards[node] = { axis, bias, span: whole ? 0 : span, phase: c, middle, facet }
        if (whole) return
        for (const side of [-1, 1]) split(node * 2 + (side + 1) / 2, level + 1, unit(plus(middle, axis, side * span * 0.67 + bias * 0.6)), axis, span * 0.7071 - side * bias * 0.52)
    }
    split(1, 0, [0, 0, 0], [0, 0, 0], 2)
    return shards
}
// One tree per star, because a turning star refills its rows on every draw
const known = new WeakMap()

/* Cuts (axis, bias), then shards (span or 0 when whole, phase, leaf) */
export const fillShatter = (rows, { seed, cells, octaves, samples }, { depth: [perCell, perOctave, least], minPixels, leaf }) => {
    const [salt, depth] = [saltAt(seed, 213), cells * perCell + octaves * perOctave + least]
    const key = [salt, depth, samples, minPixels].join()
    let tree = known.get(rows)
    if (tree?.key !== key) known.set(rows, tree = { key, shards: grow(salt, depth, samples, minPixels) })
    tree.shards.forEach(({ axis, bias, span, phase, middle, facet }, node) => {
        if (node < CUTS) rows[node].set(...axis, bias)
        rows[CUTS + node].set(span, phase, ...leaf(middle, facet))
    })
}

export const readShatter = (at, rows, seam) => {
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
