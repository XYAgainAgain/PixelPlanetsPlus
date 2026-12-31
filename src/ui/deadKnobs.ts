import { clamp } from './color'
import { bayer, createSprite, fbm, outline, paintDisc, setCell } from './pixelArt'
import { BIG, INK, RADIUS, SIZE, TAU, paintCells, smoothAt, type StarPainter } from './knobSet'
import { STAR_KNOBS as SHARED, heatColor, paletteOf } from './starKnobs'

export { STRIPS, starKnobPicture, stripRate } from './starKnobs'

const deadPalette = (colors: readonly number[]) => {
    const [crack, second, field, spark] = colors.slice(10) as [number, number, number, number]
    return { ...paletteOf(colors), crack, second, field, spark }
}

const size: StarPainter = ({ at, colors }) => {
    const p = deadPalette(colors)
    const radius = 1.6 + smoothAt(at) * 6
    return paintCells(createSprite(BIG), ({ x, y, dist }) => {
        if (dist <= radius) return heatColor(p, clamp(1 - dist / radius * 0.5, 0, 1), bayer(x, y))
        if (dist <= radius + 1) return INK
        const glow = 1 - (dist - radius) / (10.4 - radius) + (bayer(x, y) - 0.5) * 0.3
        return dist > 10.4 || glow < 0.12 ? null : glow > 0.7 ? p.cIn : glow > 0.4 ? p.cMid : p.cOut
    })
}

/* `t` is the knob's place, 0–1 */
const onDisc = (shade: (cell: Parameters<Parameters<typeof paintDisc>[2]>[0], p: ReturnType<typeof deadPalette>, t: number) => number): StarPainter => ({ at, colors }) => {
    const [p, t] = [deadPalette(colors), smoothAt(at)]
    return outline(paintDisc(createSprite(SIZE), RADIUS, (cell) => shade(cell, p, t)), INK)
}
const ripples = onDisc(({ column, row, x, y }, p, t) => {
    const wave = Math.cos(Math.hypot(x + 0.35, y + 0.4) * 9.5)
    return heatColor(p, clamp(0.7 - Math.hypot(x, y) * 0.16 + wave * t * 0.36, 0.1, 1), bayer(column, row))
})

// Heat of each facet, clockwise from 9 o'clock
const FACETS = [0.95, 0.5, 0.76, 0.24, 0.52, 0.3, 0.7, 0.86] as const
const crystal = onDisc(({ column, row, x, y }, p, t) => {
    const smooth = clamp(0.95 - Math.hypot(x, y) * 0.44, 0.2, 1)
    if (x + y < 1.5 - t * 3.1) return heatColor(p, smooth, bayer(column, row))
    const table = Math.max(Math.abs(x), Math.abs(y), (Math.abs(x) + Math.abs(y)) * 0.72)
    if (table < 0.36) return p.hot
    if (table < 0.49) return p.deep
    return heatColor(p, FACETS[Math.floor((Math.atan2(y, x) / TAU + 1.5) * 8) % 8]!)
})

const twoFaced = onDisc(({ column, row, x, y }, p, t) => {
    const seam = 1.25 - t * 2.5 + Math.sin(y * 7) * 0.12
    if (x > seam) return Math.hypot(x, y) > 0.8 ? p.deep : p.second
    return heatColor(p, clamp(0.98 - Math.hypot(x, y) * 0.44, 0.3, 1), bayer(column, row))
})

const bend = onDisc(({ column, row, x, y }, p, t) => {
    const dist = Math.hypot(x, y)
    const pull = 1 + t * 1.3 * dist * dist
    const line = Math.min(...[x, y].map((v) => Math.abs((v * pull * 1.9 + 9.5) % 1 - 0.5)))
    if (t > 0.05 && dist > 1.02 - t * 0.16) return p.hot
    return line < 0.13 ? p.vein : heatColor(p, clamp(0.84 - dist * 0.3, 0.3, 1), bayer(column, row))
})

// Disc radii
const CRACKS = [[[-0.9, -0.3], [-0.1, 0.05], [0.8, -0.35]], [[-0.1, 0.05], [-0.35, 0.5], [-0.2, 0.95]], [[0.3, -0.12], [0.35, 0.4], [0.75, 0.6]], [[-0.45, -0.12], [-0.3, -0.55], [0.05, -0.95]]] as const
const toLine = (x: number, y: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number => {
    const along = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1)
    return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay))
}
const cracks = onDisc(({ column, row, x, y }, p, t) => {
    const near = Math.min(...CRACKS.map(([a, b, c], i) => Math.min(toLine(x, y, a, b), toLine(x, y, b, c)) + (t * 4.4 > i ? 0 : 9)))
    const width = 0.05 + t * 0.09
    if (t > 0.01 && near < width) return near < width * 0.45 && t > 0.4 ? p.hot : p.crack
    if (t > 0.01 && near < width + 0.13) return p.vein
    return heatColor(p, clamp(0.62 - Math.hypot(x, y) * 0.24, 0.2, 1), bayer(column, row))
})

const paintLoops = (colors: readonly number[], count: number, reach: number, knot: number) => {
    const p = deadPalette(colors)
    const sprite = createSprite(BIG)
    const cx = BIG / 2
    for (let i = 0; i < count; i++) {
        const wide = (0.45 + 0.55 * (i + 1) / count) * reach
        for (const side of [-1, 1]) for (let step = 0; step <= 180; step++) {
            const angle = step / 180 * Math.PI
            const out = Math.sin(angle) ** 2 * wide
            const [loopX, loopY] = [side * out * Math.sin(angle), -out * Math.cos(angle) * 1.5]
            const [knotX, knotY] = [Math.cos(angle * 3 + i * 2 + side) * wide * 0.95, Math.sin(angle * 4 + i + side * 0.7) * wide * 0.8]
            const [x, y] = [cx + loopX + (knotX - loopX) * knot, cx + loopY + (knotY - loopY) * knot]
            if (x >= 1 && y >= 1 && x < BIG - 1 && y < BIG - 1) setCell(sprite, Math.floor(x), Math.floor(y), (step + i * 39) % 90 < 15 ? p.spark : p.field)
        }
    }
    return outline(paintCells(sprite, ({ x, y, dist }) => (dist > 3.6 ? null : heatColor(p, 1 - dist / 3.6 * 0.5, bayer(x, y)))), INK)
}
const field: StarPainter = ({ at, colors }) => paintLoops(colors, Math.ceil(smoothAt(at) * 3), 9.4, 0)
const tangle: StarPainter = ({ at, colors }) => paintLoops(colors, 2, 9, smoothAt(at))

const quakes = onDisc(({ column, row, x, y }, p, t) => {
    const reach = t * 7.4
    const [dx, dy] = [(x + 0.12) * RADIUS, (y - 0.08) * RADIUS]
    const dist = Math.hypot(dx, dy)
    const spike = reach * (0.42 + 0.58 * Math.abs(Math.cos(Math.atan2(dy, dx) * 2.5 + 0.4)) ** 3)
    if (t > 0.01 && dist < spike) return dist < spike * 0.55 ? p.hot : p.crack
    if (t > 0.01 && Math.abs(dist - reach - 0.6) < 0.7) return p.bright
    const grain = (fbm(x * 2.4 + 3, y * 2.4 + 5, 2, 41) - 0.5) * 0.4
    return heatColor(p, clamp(0.5 - Math.hypot(x, y) * 0.2 + grain, 0.1, 0.8), bayer(column, row))
})

// Disc radii
const POLES = [[0.38, -0.42], [-0.42, 0.46]] as const
const hotSpots = onDisc(({ column, row, x, y }, p, t) => {
    const near = Math.min(...POLES.map(([px, py]) => Math.hypot(x - px, y - py))) - t * 0.6
    if (t > 0.01 && near < 0.02) return p.hot
    return heatColor(p, clamp(0.46 - Math.hypot(x, y) * 0.16 + (t > 0.01 ? clamp(0.4 - near, 0, 0.4) : 0), 0.1, 1), bayer(column, row))
})

export const STAR_KNOBS: Readonly<Record<string, StarPainter>> = { ...SHARED, size, ripples, crystal, twoFaced, bend, cracks, field, tangle, quakes, hotSpots }
