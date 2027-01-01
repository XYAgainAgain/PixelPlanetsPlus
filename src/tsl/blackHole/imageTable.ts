import { SHADOW, tracePath } from '../../shared/blackHole/table.js'

export const [IMAGE_COLUMNS, IMAGE_ROWS] = [96, 288]
/* Horizon radii; a nearer rock is drawn from here */
export const NEAREST = 1.5
export const LAST_ROW = 1.5 * Math.PI
const PATHS = 900

/* Where the light of a place leaves for the viewer. A column is √(NEAREST ÷ r), and a row an angle from the viewer's side, 0 to LAST_ROW.
   x: the distance on the screen over r. y and z: how fast that distance grows with r, and with the angle times r. */
export const imageTable = (): Float32Array => {
    const [step, data] = [LAST_ROW / (IMAGE_ROWS - 1), new Float32Array(IMAGE_COLUMNS * IMAGE_ROWS * 4)]
    // Aims crowd toward the shadow's edge, where a path's end moves most, and reach e^10 times as near and as far
    const aims = Array.from({ length: PATHS }, (_, i) => {
        const at = i / (PATHS - 1) * 2 - 1
        return SHADOW * Math.exp(Math.sign(at) * Math.expm1(Math.abs(at) * Math.log(1e6)) / 1e5)
    })
    const paths = aims.map((aim) => tracePath(aim, step, IMAGE_ROWS).v)
    const shares = Array.from({ length: IMAGE_ROWS }, (_, row) => {
        const line = new Float64Array(IMAGE_COLUMNS)
        const inverse = (k: number): number => paths[k]![row]! / aims[k]!
        let k = PATHS - 1
        for (let column = 1; column < IMAGE_COLUMNS; column += 1) {
            const wanted = (column / (IMAGE_COLUMNS - 1)) ** 2 / NEAREST
            while (k > 1 && inverse(k - 1) < wanted) k -= 1
            const [wide, narrow, far, near] = [aims[k]!, aims[k - 1]!, paths[k]![row]!, paths[k - 1]![row]!]
            // Between two neighbors, b ÷ r is even in b
            const share = Math.min(1, Math.max(0, (wanted * wide - far) / (near - far - wanted * (narrow - wide))))
            line[column] = far + (near - far) * share
        }
        line[0] = Math.max(Math.sin(row * step), 0)
        return line
    })
    const slope = (at: (i: number) => number, i: number, last: number): number => {
        const [low, high] = [Math.max(0, i - 1), Math.min(last, i + 1)]
        return (at(high) - at(low)) / (high - low)
    }
    for (let row = 0; row < IMAGE_ROWS; row += 1) for (let column = 0; column < IMAGE_COLUMNS; column += 1) {
        const share = shares[row]![column]!
        // r falls with the square of the column
        data.set([share, share - column * slope((i) => shares[row]![i]!, column, IMAGE_COLUMNS - 1) / 2, slope((i) => shares[i]![column]!, row, IMAGE_ROWS - 1) / step, 0], (row * IMAGE_COLUMNS + column) * 4)
    }
    return data
}
