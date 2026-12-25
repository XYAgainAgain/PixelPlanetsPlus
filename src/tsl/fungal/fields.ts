/* Mirrors readCell in src/shared/fungal.js on the CPU */
/* Here and in plant.ts, only integers, plain arithmetic, and Math.sqrt: browsers round them alike, so a seed keeps its sprouts */

export type Spot = readonly [number, number, number]

const [X, Y, Z, SALT] = [0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D, 0x27D4EB2F]
// Cells per radius, then swings by octave, from fungal.js; warp and pool are fixed, so no knob moves a sprout
const FLOWS = [[3.75, 0.5], [8.1375, 0.225]] as const
const GROUNDS = [[1.152, 0, 0.17], [2.5, 0.5, 0.19], [5.425, 0.225, 0.0855]] as const
const [WARP, POOL_LEVEL] = [0.4, 0.45]
const CLUMP_CELLS = 1.7

const readCell = (at: Spot, scale: number, offset: Spot, salt: number, width: number, shifts: readonly number[]): number[] => {
    const top = 1 << width
    const place = at.map((v, i) => v * scale + offset[i]!)
    const cell = place.map(Math.floor)
    const f = place.map((v, i) => v - cell[i]!)
    const ease = f.map((v) => v * v * (3 - 2 * v))
    const sums = shifts.map(() => 0)
    for (let corner = 0; corner < 8; corner += 1) {
        const step = [corner & 1, corner >> 1 & 1, corner >> 2]
        let h = Math.imul(cell[0]! + step[0]!, X) ^ Math.imul(cell[1]! + step[1]!, Y) ^ Math.imul(cell[2]! + step[2]!, Z) ^ salt
        h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D)
        h = Math.imul(h ^ h >>> 12, 0x297A2D39)
        h ^= h >>> 15
        const share = step.reduce((all, s, i) => all * (s ? ease[i]! : 1 - ease[i]!), 1)
        shifts.forEach((shift, k) => {
            step.forEach((s, i) => { sums[k]! += share * (f[i]! - s) * ((2 * (h >>> shift + i * width & top - 1) + 1) / top - 1) })
        })
    }
    return sums
}
const salted = (salt: number, group: number, i: number): number => salt + Math.imul(group + i, X) | 0

/* sin(2π × turns) to within 0.002 */
const wave = (turns: number): number => {
    const t = (turns - Math.floor(turns)) * 2
    const half = t < 1 ? t : t - 1
    const hump = half * (1 - half)
    return (t < 1 ? 16 : -16) * hump / (5 - 4 * hump)
}

export interface Site {
    readonly charm: number
    /* Mirrors `travel` in fungalLines, at two warp octaves */
    readonly travel: number
}

export const surveyor = (seed: number) => {
    const salt = Math.imul(seed, SALT)
    return (at: Spot): Site => {
        const flow = [0, 0]
        FLOWS.forEach(([cells, swing], i) => {
            readCell(at, cells, [0.37, 0.61, 0.13], salted(salt, 1, i), 2, [0, 6]).forEach((v, k) => { flow[k]! += v * swing })
        })
        const [turn, lift] = [flow[0]!, flow[1]! / 2]
        const out = wave(lift + 0.25)
        const swept = [wave(turn + 0.25) * out, wave(lift), wave(turn) * out].map((v, i) => at[i]! + v * WARP * 0.4) as unknown as Spot
        let [ground, tint] = [0.5, 0.5]
        GROUNDS.forEach(([cells, rise, hue], i) => {
            const [up, side] = readCell(swept, cells, [0.71, 0.29, 0.43], salted(salt, 8, i), 5, [0, 15]) as [number, number]
            ground += up * rise
            tint += side * hue
        })
        const above = ground * 0.65 + tint * 0.35 - POOL_LEVEL
        const [clump] = readCell(at, CLUMP_CELLS, [0.29, 0.83, 0.47], salted(salt, 50, 0), 5, [0]) as [number]
        // Shores score best, open pool worst; flow[1] thickens trunks
        const shore = above < -0.12 ? -0.3 : 0.25 * Math.max(0, 1 - Math.abs(above + 0.02) / 0.1)
        return { charm: clump + shore + flow[1]! * 0.8, travel: (flow[0]! - flow[1]! * 0.6) * 1.1 }
    }
}
