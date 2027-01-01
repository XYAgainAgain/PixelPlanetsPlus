export const SHADOW = 1.5 * Math.sqrt(3)

export const COLUMNS = 512
export const ROWS = 256
const HALF = COLUMNS / 2
// The bend grows with the log of the distance to SHADOW, so columns crowd there
export const CROWD = 0.002
export const SPREAD = Math.log(1 + 1 / CROWD)
const STEPS = 6
const SWALLOWED = 1.25
export const MOST_BEND = 12

/* The screen distance of a column; the last is an unbent path */
const columnOf = (i) => {
    const inside = i < HALF
    const share = (inside ? HALF - 1 - i : i - HALF) / (HALF - 1)
    const off = CROWD * (Math.exp(share * SPREAD) - 1)
    return inside ? SHADOW * (1 - Math.min(off, 1)) : off >= 1 - 1e-9 ? Infinity : SHADOW / (1 - off)
}

/* v'' + v = 1.5 v² ÷ b */
export const tracePath = (b, angles, count, most = count) => {
    const pull = b === Infinity ? 0 : 1.5 / Math.max(b, 1e-6)
    const limit = b === Infinity ? 1e9 : SWALLOWED * b
    const out = new Float64Array(count)
    const h = angles / STEPS
    const force = (v) => pull * v * v - v
    let [v, slope, state, bend] = [0, 1, 0, MOST_BEND]
    for (let row = 1; row < count || (state === 0 && row < most); row++) {
        for (let k = 0; k < STEPS; k++) {
            if (state === 2) break
            if (state === 1) { v = Math.max(v + slope * h, -1); continue }
            const s1 = force(v), v2 = v + slope * h / 2, p2 = slope + s1 * h / 2
            const s2 = force(v2), v3 = v + p2 * h / 2, p3 = slope + s2 * h / 2
            const s3 = force(v3), v4 = v + p3 * h, p4 = slope + s3 * h
            const next = v + h * (slope + 2 * p2 + 2 * p3 + p4) / 6
            slope += h * (s1 + 2 * s2 + 2 * s3 + force(v4)) / 6
            if (next < 0) {
                bend = ((row - 1) * STEPS + k + v / (v - next)) * h - Math.PI
                state = 1
            }
            v = next
            if (v >= limit) { v = limit; state = 2 }
        }
        if (row < count) out[row] = v
    }
    return { v: out, bend: Math.min(bend, MOST_BEND) }
}

const word = new Float32Array(1)
const bits = new Uint32Array(word.buffer)
const toHalf = (value) => {
    word[0] = value
    const sign = bits[0] >>> 16 & 0x8000
    const size = Math.abs(value)
    if (size < 2 ** -14) return sign | Math.round(size * 2 ** 24)
    const whole = (bits[0] & 0x7FFFFFFF) + 0x1000
    return sign | whole - 0x38000000 >>> 13
}

/* A row is an angle from 0 to π. RGB: v at that angle, one half turn on, and two. A: the whole bend. */
export const lensTable = () => {
    const data = new Uint16Array(COLUMNS * ROWS * 4)
    const angle = Math.PI / (ROWS - 1)
    for (let i = 0; i < COLUMNS; i++) {
        const { v, bend } = tracePath(columnOf(i), angle, ROWS * 3 - 2, Math.ceil((MOST_BEND + Math.PI) / angle))
        for (let row = 0; row < ROWS; row++) {
            const at = (row * COLUMNS + i) * 4
            for (let turn = 0; turn < 3; turn++) data[at + turn] = toHalf(v[row + turn * (ROWS - 1)])
            data[at + 3] = toHalf(bend)
        }
    }
    return data
}
