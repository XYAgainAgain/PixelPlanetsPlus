import { clamp, float, log, max, select, vec2 } from 'three/tsl'
import { COLUMNS, CROWD, ROWS, SHADOW, SPREAD } from './table.js'

const HALF = COLUMNS / 2

export const lensColumn = (b) => {
    const outside = b.greaterThanEqual(SHADOW)
    const off = select(outside, float(SHADOW).div(max(b, 0.001)).oneMinus(), b.div(SHADOW).oneMinus())
    const share = log(max(off, 0.0).div(CROWD).add(1.0)).mul((HALF - 1) / SPREAD)
    return select(outside, share.add(HALF), float(HALF - 1).sub(share)).add(0.5).div(COLUMNS)
}
export const readLens = (table, column, angle) =>
    table.sample(vec2(column, clamp(angle.div(Math.PI), 0.0, 1.0).mul(ROWS - 1).add(0.5).div(ROWS))).level(0)
