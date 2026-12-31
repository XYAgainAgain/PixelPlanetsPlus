import { clamp } from './color'
import { bayer, createSprite, fbm, outline, paintDisc, raise, setCell, type Sprite } from './pixelArt'

export interface StarKnobLook {
    readonly at: number
    readonly value: number
    /* Packed, in the star's palette order */
    readonly colors: readonly number[]
}
export type StarPainter = (look: StarKnobLook) => Sprite

export const STRIP_FRAMES = 24

export const SIZE = 18
export const BIG = 22
// Cells; at 7.6 the disc has a two-cell nub on each side
export const RADIUS = 7.8
export const INK = 0x070912
export const TAU = Math.PI * 2

export const paletteOf = (colors: readonly number[]) => {
    const [hot, bright, surface, shade, deep, vein, spot, cIn, cMid, cOut, prom, pDeep] = colors
    // Coolest (0) to white-hot (6)
    return { hot, bright, deep, vein, spot, cIn, cMid, cOut, prom, pDeep, stops: [spot, vein, deep, shade, surface, bright, hot] }
}
type Palette = ReturnType<typeof paletteOf>

export const heatColor = (p: Palette, heat: number, dither = 0.5): number => {
    const scaled = clamp(heat, 0, 1) * 6
    const base = Math.floor(scaled)
    return p.stops[base + (scaled - base > dither ? 1 : 0)]
}

const wrap = (turns: number): number => (turns % 1 + 1) % 1
export const smoothAt = (at: number): number => Math.round(clamp(at, 0, 1) * 360) / 360
const detailStep = (value: number): number => clamp(Math.round(value), -2, 3)
const armsCount = (value: number): number => clamp(Math.round(value), 0, 6)
const planetCount = (value: number): number => clamp(Math.round(value), 0, 5)
const pulseLevel = (at: number): number => Math.round(clamp(at, 0, 1) * 24) / 24

interface Cell {
    readonly x: number
    readonly y: number
    // From (cx, cy), in cells
    readonly dx: number
    readonly dy: number
    readonly dist: number
}
/* Skips the border; null leaves a cell alone */
export const paintCells = (sprite: Sprite, shade: (cell: Cell) => number | null, cx = sprite.width / 2, cy = sprite.height / 2): Sprite => {
    for (let y = 1; y < sprite.height - 1; y++) {
        for (let x = 1; x < sprite.width - 1; x++) {
            const [dx, dy] = [x + 0.5 - cx, y + 0.5 - cy]
            const color = shade({ x, y, dx, dy, dist: Math.hypot(dx, dy) })
            if (color !== null) setCell(sprite, x, y, color)
        }
    }
    return sprite
}

const paintSwatch = (shade: (x: number, y: number, nx: number, ny: number) => number): Sprite =>
    outline(paintCells(createSprite(SIZE), ({ x, y, dx, dy }) => Math.abs(dx) + Math.abs(dy) > 13.5 ? null : shade(x, y, dx / 7.5, dy / 7.5)), INK)

export const buildStrip = (size: number, paintFrame: (phase: number) => Sprite): Sprite => {
    const strip = createSprite(size * STRIP_FRAMES, size)
    for (let frame = 0; frame < STRIP_FRAMES; frame++) {
        const piece = paintFrame(frame / STRIP_FRAMES)
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const color = piece.cells[y * size + x]
                if (color !== undefined && color >= 0) setCell(strip, frame * size + x, y, color)
            }
        }
    }
    return strip
}

const paintCore = (sprite: Sprite, cx: number, cy: number, radius: number, p: Palette): void => {
    paintCells(sprite, ({ x, y, dist }) => dist > radius ? null : heatColor(p, clamp(1 - (dist / radius) * 0.44, 0.2, 1), bayer(x, y)), cx, cy)
}

/* Star */

const temperature: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    // Odd, so the one-cell spikes sit on the center
    const sprite = createSprite(21)
    const cx = 10
    const cy = 10
    const coreR = 4.4 + t
    const arm = Math.round(4 + t * 5)
    const diag = Math.round(clamp((t - 0.35) / 0.65, 0, 1) * 6)

    for (let s = 1; s <= diag; s++) {
        const color = s <= 2 ? p.cIn : s <= 4 ? p.cMid : p.cOut
        for (const [dx, dy] of [[-s, -s], [s, -s], [-s, s], [s, s]] as const) setCell(sprite, cx + dx, cy + dy, color)
    }

    const shoulder = Math.floor(arm * 0.62)
    for (let s = 1; s <= arm; s++) {
        const frac = s / Math.max(1, arm)
        const color = frac < 0.34 ? p.hot : frac < 0.64 ? p.cIn : frac < 0.86 ? p.cMid : p.cOut
        for (const [dx, dy] of [[-s, 0], [s, 0], [0, -s], [0, s]] as const) setCell(sprite, cx + dx, cy + dy, color)
        if (s <= shoulder && t > 0.3) {
            const side = s <= 3 ? p.bright : p.cIn
            for (const [dx, dy] of [[-s, -1], [-s, 1], [s, -1], [s, 1], [-1, -s], [1, -s], [-1, s], [1, s]] as const) {
                setCell(sprite, cx + dx, cy + dy, side)
            }
        }
    }

    return outline(paintCells(sprite, ({ x, y, dist }) => {
        if (dist > coreR) return null
        const heat = clamp(0.68 + t * 0.32 - (dist / coreR) * (0.48 - t * 0.16), 0.18, 1)
        return heatColor(p, heat, bayer(x, y))
    }, cx + 0.5, cy + 0.5), INK)
}

const luminosity: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const radius = 4.5 + t * (RADIUS - 4.5)
    const freq = 2.4 - t * 1.1
    return outline(paintCells(createSprite(SIZE), ({ x, y, dx, dy, dist }) => {
        if (dist > radius) return null
        const boil = (fbm(dx / radius * freq + 2.8, dy / radius * freq + 4.3, 2, 11) - 0.5) * 0.24
        const heat = clamp(0.98 - dist / radius * 0.58 + boil, 0.22, 1)
        return heatColor(p, heat, bayer(x, y))
    }), INK)
}

/* Surface */

const mixLook: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    return paintSwatch((x, y, nx, ny) => {
        const warp = fbm(nx * 1.7 + 2.1, ny * 1.7 + 1.3, 2, 13) * 3.2
        const ribbons = clamp(0.56 + Math.sin(nx * 4.2 + ny * 3 + warp) * 0.4, 0.14, 1)
        const bx = (nx + 0.18) * 2.7 + Math.sin(ny * 2.2) * 0.42
        const by = (ny - 0.15) * 2.7 + Math.cos(nx * 2.2) * 0.42
        const billows = clamp(0.12 + Math.abs(Math.sin(bx) * Math.sin(by)) ** 0.72 * 0.88, 0.12, 1)
        const sweep = clamp(t * 2.5 - 0.75 - (nx * 0.4 + ny * 0.35), 0, 1)
        const heat = ribbons * (1 - sweep) + billows * sweep
        return heatColor(p, heat, bayer(x, y))
    })
}

const scale: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const freq = 4.6 * 0.21 ** t
    return outline(paintDisc(createSprite(SIZE), RADIUS, ({ column, row, x, y, u, v }) => {
        const n = fbm(u * freq + 3.7, v * freq + 2.4, 2, 19)
        const wave = Math.sin(u * freq * 1.85 + n * 3.6) * Math.cos(v * freq * 1.85 - n * 3.1)
        const heat = clamp(0.6 + wave * 0.4 + (n - 0.5) * 0.34 - Math.hypot(x, y) * 0.26, 0.14, 1)
        return heatColor(p, heat, bayer(column, row))
    }), INK)
}

const detail: StarPainter = ({ value, colors }) => {
    const p = paletteOf(colors)
    const step = detailStep(value)
    const level = (step + 2) / 5
    return outline(paintCells(createSprite(SIZE), ({ x, y, dist }) => {
        if (dist > 14.8) return null
        const base = clamp(1 - (dist / 14.8) * 0.56, 0.3, 1)
        let grain = 0
        if (step === -1) {
            grain = (fbm(x * 0.17 + 3.1, y * 0.17 + 1.9, 1, 37) - 0.5) * 0.22
        } else if (step >= 0) {
            const f = 0.24 + level * 0.32
            grain = (fbm(x * f + 4.1, y * f + 2.3, clamp(step + 2, 1, 5), 37) - 0.5) * (0.42 + level * 0.42)
            if (step >= 2) grain += Math.sin(x * 2.1 + y * 1.7) * Math.cos(x * 1.3 - y * 2.4) * (step - 1) * 0.12
        }
        return heatColor(p, base + grain, step <= -1 ? 0.5 : bayer(x, y))
    }, 1.5, 16.5), INK)
}

const cover: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    return outline(paintDisc(createSprite(SIZE), RADIUS, ({ column, row, x, y, u, v }) => {
        const base = clamp(0.98 - Math.hypot(x, y) * 0.44, 0.38, 1)
        const belt = 1 - Math.abs(Math.abs(v) - 0.34) * 0.42
        const field = fbm(u * 2.35 + 1.8, v * 2.35 + 5.4, 3, 23) * 0.78 + belt * 0.22
        const depth = field - (0.88 - t * 0.38)
        if (t > 0.01 && depth > 0.09) return p.spot
        if (t > 0.01 && depth > 0) return p.vein
        if (t > 0.01 && depth > -0.05) return p.hot
        return heatColor(p, base, bayer(column, row))
    }), INK)
}

const threads: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const signed = smoothAt(at) * 2 - 1
    const strength = Math.abs(signed)
    return paintSwatch((x, y, nx, ny) => {
        const base = clamp(0.66 - Math.hypot(nx, ny) * 0.2, 0.36, 0.8)
        const w1 = (fbm(nx * 1.8 + 1.2, ny * 1.8 + 3.4, 2, 53) - 0.5) * 0.34
        const w2 = (fbm(nx * 1.8 + 5.7, ny * 1.8 + 1.1, 2, 89) - 0.5) * 0.32
        const lines = [
            [Math.abs(ny - Math.sin(nx * 2.4 + 0.5) * 0.42 + w1), 0.06],
            [Math.abs(nx + Math.cos(ny * 2.2 - 0.3) * 0.38 + w2), 0.3],
            [Math.abs((nx - ny) * 0.72 + 0.45 + Math.sin((nx + ny) * 2.6) * 0.26), 0.56],
            [Math.abs((nx + ny) * 0.72 - 0.48 + Math.cos((nx - ny) * 2.8) * 0.24), 0.76],
        ] as const
        let hit = 0
        for (const [dist, start] of lines) {
            const amp = clamp((strength - start) / 0.26, 0, 1)
            if (amp <= 0) continue
            const half = 0.055 + amp * 0.055
            if (dist < half) hit = Math.max(hit, amp * (1 - dist / half * 0.45))
        }
        if (hit > 0) {
            if (signed < 0) return hit > 0.65 ? p.spot : hit > 0.35 ? p.vein : p.deep
            return hit > 0.5 ? p.hot : p.bright
        }
        const tone = signed > 0 ? base - strength * 0.16 : base
        return heatColor(p, tone, bayer(x, y))
    })
}

const contrast: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const gain = 0.05 + t * 1.9
    return outline(paintCells(createSprite(SIZE), ({ x, y, ...cell }) => {
        const [dx, dy] = [cell.dx / 7.5, cell.dy / 7.5]
        if (Math.abs(dx) ** 0.72 + Math.abs(dy) ** 0.72 > 1.16) return null
        const wobble = (fbm(dx * 2.2 + 1.5, dy * 2.2 + 1.5, 2, 61) - 0.5) * 0.75
        const cells = Math.cos(dx * 6.4 + wobble) * Math.cos(dy * 6.4 - wobble) * 0.46
        const raw = 0.54 + (0.26 - Math.hypot(dx, dy) * 0.32) + cells
        const heat = 0.54 + (raw - 0.54) * gain
        return heatColor(p, heat, bayer(x, y))
    }), INK)
}

const patches: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    return outline(paintDisc(createSprite(SIZE), RADIUS, ({ column, row, x, y, u, v }) => {
        const base = clamp(0.76 - Math.hypot(x, y) * 0.28, 0.36, 0.92)
        const warp = (fbm(u * 1.4 + 2.1, v * 1.4 + 3.7, 2, 43) - 0.5) * 1.1
        const patch = Math.sin(u * 2.8 + 0.3 + warp) * Math.sin(v * 2.8 - 0.2 - warp)
        return heatColor(p, base + patch * t * 0.62, bayer(column, row))
    }), INK)
}

const limb: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    return outline(paintDisc(createSprite(SIZE), RADIUS, ({ column, row, x, y }) => {
        const mu = Math.sqrt(Math.max(0, 1 - x * x - y * y))
        const heat = clamp(0.98 - (1 - mu) * (0.1 + t * 0.98), 0, 1)
        return heatColor(p, heat, bayer(column, row))
    }), INK)
}

const warmth: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const baseR = 6.2 + t * 1.4
    const shift = (t - 0.5) * 0.94
    const sprite = paintCells(createSprite(BIG), ({ x, y, dx, dy, dist }) => {
        const edge = baseR + (0.55 + t * 0.85) * Math.cos(Math.atan2(dy, dx) * 8)
        if (dist > edge) return null
        const heat = clamp(0.8 - (dist / edge) * 0.34 + shift, 0.14, 1)
        return heatColor(p, heat, bayer(x, y))
    })
    if (t > 0.78) {
        for (const [x, y] of [[3, 3], [18, 3], [3, 18], [18, 18]] as const) setCell(sprite, x, y, t > 0.9 ? p.hot : p.cIn)
    }
    return outline(sprite, INK)
}

const hatch: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const band = 0.02 + t * 1.18
    return paintSwatch((x, y, nx, ny) => {
        const across = (nx + ny) * 0.5
        const ratio = clamp((across + band * 0.5) / band, 0, 1)
        return ratio > bayer(x, y) ? p.deep : p.hot
    })
}

const starOutline: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    return outline(paintCells(createSprite(BIG), ({ x, y, dx, dy, dist }) => {
        const ang = Math.atan2(dy, dx)
        const wobble = Math.sin(ang * 3 + 0.5) * 0.48 + Math.sin(ang * 5 - 1.2) * 0.34 + Math.cos(ang * 2 + 2.1) * 0.24
        const edge = 6.7 * (1 + t * 0.36 * wobble)
        if (dist > edge) return null
        const heat = clamp(0.95 - (dist / edge) * 0.56 + wobble * t * 0.28, 0.14, 1)
        return heatColor(p, heat, bayer(x, y))
    }), INK)
}

const squash: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const q = 0.5 + smoothAt(at) * 0.5
    const rx = RADIUS / q ** 0.32
    const ry = rx * q
    return outline(paintCells(createSprite(BIG), ({ x, y, dx, dy }) => {
        const [nx, ny] = [dx / rx, dy / ry]
        const dist = Math.hypot(nx, ny)
        if (dist > 1) return null
        const streak = (1 - q) * 2 * Math.sin(ny * 8.5 + nx * 1.4) * 0.1
        const heat = clamp(0.98 - dist * 0.56 + streak, 0.18, 1)
        return heatColor(p, heat, bayer(x, y))
    }), INK)
}

const poles: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const cos = Math.cos(-0.24)
    const sin = Math.sin(-0.24)
    const sprite = paintCells(createSprite(SIZE), ({ x, y, dx, dy }) => {
        const ex = (dx * cos + dy * sin) / 7.5
        const ey = (-dx * sin + dy * cos) / 6.5
        const dist = Math.hypot(ex, ey)
        if (dist > 1) return null
        const polar = (ey * ey - 0.34) * t * 1.18
        const heat = clamp(0.88 - dist * (0.48 - t * 0.16) + polar, 0.08, 1)
        return heatColor(p, heat, bayer(x, y))
    })
    if (t > 0.72) {
        setCell(sprite, 7, 1, p.hot)
        setCell(sprite, 10, 16, p.hot)
    }
    return outline(sprite, INK)
}

/* Corona & Activity */

const reach: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)
    const center = BIG / 2
    const coreR = 5
    const rays = 12
    for (let y = 0; y < BIG; y++) {
        for (let x = 0; x < BIG; x++) {
            const dx = x + 0.5 - center
            const dy = y + 0.5 - center
            const dist = Math.hypot(dx, dy)
            if (dist <= coreR) {
                const rim = dist > coreR - 0.9 ? 0.36 : clamp(1 - (dist / coreR) * 0.55, 0.42, 1)
                setCell(sprite, x, y, heatColor(p, rim, bayer(x, y)))
                continue
            }
            const ang = Math.atan2(dy, dx)
            const sector = (ang / TAU) * rays
            const index = Math.round(sector)
            const delta = Math.abs(sector - index) * (TAU / rays)
            const primary = (index & 1) === 0
            const length = primary ? 1 + t * 5 : (0.75 + t * 3.6) * (((index + 12) % 4) === 1 ? 0.92 : 0.78)
            if (dist > coreR + length) continue
            const frac = (dist - coreR) / Math.max(0.5, length)
            const perp = Math.abs(Math.sin(delta)) * dist
            const halfW = (1 - frac) * (primary ? 0.92 : 0.72) + 0.14
            if (perp > halfW) continue
            const d = bayer(x, y)
            if (frac < 0.28 + d * 0.14) setCell(sprite, x, y, p.cIn)
            else if (frac < 0.64 + d * 0.18) setCell(sprite, x, y, p.cMid)
            else if (frac < 0.88 + d * 0.16) setCell(sprite, x, y, p.cOut)
        }
    }
    return sprite
}

const strength: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const coreR = 5.8
    const haloR = 10.4
    return paintCells(createSprite(BIG), ({ x, y, dist }) => {
        const d = bayer(x, y)
        if (dist <= coreR) return heatColor(p, clamp(0.84 + t * 0.16 - (dist / coreR) * (0.48 - t * 0.24), 0.24, 1), d)
        if (t <= 0.01 || dist > haloR) return null
        const fall = 1 - (dist - coreR) / (haloR - coreR)
        const glow = fall ** 1.45 * t * 1.42
        if (glow > 0.92 + (d - 0.5) * 0.2) return p.hot
        if (glow > 0.54 + (d - 0.5) * 0.3) return p.cIn
        if (glow > 0.26 + (d - 0.5) * 0.3) return p.cMid
        return glow > 0.09 + (d - 0.5) * 0.22 ? p.cOut : null
    })
}

const activity: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)

    const paintArch = (cx: number, cy: number, rx: number, ry: number, hot: boolean): void => {
        paintCells(sprite, ({ y, dx, dy }) => {
            const ring = Math.abs(Math.hypot(dx / rx, dy / ry) - 1)
            return y > cy + 2 || ring > 0.32 ? null : ring >= 0.14 ? p.pDeep : hot ? p.hot : p.prom
        }, cx, cy)
    }

    const s1 = clamp((t - 0.08) / 0.44, 0, 1)
    if (s1 > 0) paintArch(7.5, 13.4, 1.5 + s1 * 2.3, 1.1 + s1 * 4.1, false)
    const s2 = clamp((t - 0.32) / 0.44, 0, 1)
    if (s2 > 0) paintArch(14.5, 14, 1.4 + s2 * 2.5, 1.1 + s2 * 4.6, t > 0.8)

    const s3 = clamp((t - 0.54) / 0.46, 0, 1)
    if (s3 > 0) {
        const height = 2 + s3 * 8.4
        for (let step = 0; step <= 18; step++) {
            const frac = step / 18
            const px = Math.round(10.5 + Math.sin(frac * 2.4) * 1.4 * s3)
            const py = Math.round(12.2 - frac * height)
            if (py < 2) continue
            setCell(sprite, px, py, frac < 0.55 ? p.hot : p.prom)
            if (frac < 0.7) setCell(sprite, px - 1, py, p.pDeep)
            if (frac < 0.45) setCell(sprite, px + 1, py, p.prom)
        }
    }

    if (t > 0.74) setCell(sprite, 4, 6, p.prom)
    if (t > 0.82) setCell(sprite, 16, 4, p.hot)
    if (t > 0.9) {
        setCell(sprite, 9, 2, p.hot)
        setCell(sprite, 18, 8, p.prom)
    }

    const painted = outline(paintCells(sprite, ({ x, y, dist }) =>
        dist > 13.6 ? null : heatColor(p, clamp(0.46 + (13.6 - dist) / 7.5 * 0.54, 0.42, 1), bayer(x, y)), 11, 25.5), INK)
    // Keeps the horizon on the track until the arches above it have grown
    return raise(painted, Math.round(5.5 * (1 - t)))
}

const SMALL_FLARES = [
    [-0.65, 0.82], [0.22, 0.62], [1.08, 0.42], [1.94, 0.32], [2.8, 0.52], [3.66, 0.72], [-2.5, 0.88],
] as const

const flares: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)
    const cx = BIG / 2
    const cy = BIG / 2 + t * 3.5
    const coreR = 4.8

    for (const [ang, fade] of SMALL_FLARES) {
        const amp = clamp(1 - t / fade, 0, 1)
        const height = amp * (1.8 + (1 - amp) * 0.9)
        if (height < 0.75) continue
        const cos = Math.cos(ang)
        const sin = Math.sin(ang)
        const width = 1.1 + height * 0.55
        const root = coreR - 0.6
        paintCells(sprite, ({ dx, dy }) => {
            const along = dx * cos + dy * sin
            const across = -dx * sin + dy * cos
            const band = Math.abs(Math.hypot((along - root) / (height + 0.6), across / width) - 1)
            return along < coreR - 0.4 || band > 0.28 ? null : band < 0.13 ? p.prom : p.pDeep
        }, cx, cy)
    }

    const archY = cy - (4 - t * 1.8)
    const archRx = 1.9 + t * 2.3
    const archRy = 2.2 + t * 8
    const thick = 0.26 - t * 0.08
    paintCells(sprite, ({ y, dx, dy }) => {
        const band = Math.abs(Math.hypot(dx / archRx, dy / archRy) - 1)
        if (y > archY + 1.5 || band > thick) return null
        const crown = t > 0.45 && y < archY - archRy * 0.55
        return band >= thick * 0.46 ? p.pDeep : crown ? p.hot : p.prom
    }, cx, archY)

    paintCore(sprite, cx, cy, coreR, p)
    return outline(sprite, INK)
}

/* Disk */

interface DiskCell {
    readonly dist: number
    readonly along: number
    readonly across: number
    readonly x: number
    readonly y: number
}

const paintTiltedDisk = (
    sprite: Sprite,
    tilt: number,
    squashY: number,
    inner: number,
    outer: number,
    front: boolean,
    shade: (cell: DiskCell) => number | null,
): void => {
    const cos = Math.cos(tilt)
    const sin = Math.sin(tilt)
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const along = dx * cos + dy * sin
        const across = dy * cos - dx * sin
        const dist = Math.hypot(along, across / squashY)
        return (across >= 0) !== front || dist < inner || dist > outer ? null : shade({ dist, along, across, x, y })
    })
}

const diskWidth: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)
    const inner = 4.2
    const outer = 5.3 + t * 4.4
    const shade = ({ dist, across, x, y }: DiskCell): number => {
        const frac = (dist - inner) / Math.max(0.5, outer - inner)
        const d = (bayer(x, y) - 0.5) * 0.16
        if (frac + d < 0.28) return across >= 0 ? p.hot : p.cIn
        return frac + d < 0.64 ? p.cMid : p.cOut
    }
    paintTiltedDisk(sprite, -0.31, 0.38, inner, outer, false, shade)
    paintCore(sprite, BIG / 2, BIG / 2, 3.3, p)
    paintTiltedDisk(sprite, -0.31, 0.38, inner, outer, true, shade)
    return outline(sprite, INK)
}

const diskThickness: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)
    const center = BIG / 2
    paintCore(sprite, center, center, 4.3, p)
    return outline(paintCells(sprite, (cell) => {
        const [dx, dy] = [Math.abs(cell.dx), Math.abs(cell.dy)]
        const halfH = 0.55 + t * 4.5 * (0.14 + 0.86 * (dx / 9.4) ** 1.45)
        if (dx > 9.4 || dy > halfH) return null
        if (t < 0.12) return dx < 4.5 ? p.cIn : p.cMid
        const vFrac = dy / halfH
        return vFrac > 0.68 ? dx < 6 ? p.cIn : p.cMid : vFrac > 0.3 ? p.cOut : p.vein
    }), INK)
}

const diskDensity: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)
    const inner = 5.4
    const outer = 9.6
    const backShade = ({ dist, x, y }: DiskCell): number | null => {
        const d = bayer(x, y)
        if (d > 0.32 + t * 0.68) return null
        if (t > 0.65) return dist < 7.2 ? p.cOut : p.vein
        return dist < 7.2 ? p.cIn : p.cMid
    }
    const frontShade = ({ dist, x, y }: DiskCell): number | null => {
        const d = bayer(x, y)
        if (d > 0.3 + t * 0.72) return null
        const edge = Math.abs((dist - inner) / (outer - inner) - 0.45)
        if (t < 0.3) return edge < 0.25 ? p.hot : p.cIn
        if (t < 0.68) return edge < 0.22 ? p.cMid : p.cOut
        return edge < 0.26 ? p.spot : p.vein
    }
    paintTiltedDisk(sprite, 0.24, 0.28, inner, outer, false, backShade)
    paintCore(sprite, BIG / 2, BIG / 2, 5.7, p)
    paintTiltedDisk(sprite, 0.24, 0.28, inner, outer, true, frontShade)
    return outline(sprite, INK)
}

const diskDetail: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    return outline(paintCells(createSprite(SIZE), ({ x, y, dx, dy, dist: r }) => {
        if (r <= 4.3) return r < 2.6 ? p.hot : p.bright
        if (r < 5.7 || r > 15.6) return null
        const ang = Math.atan2(-dy, dx)
        const base = clamp(0.92 - ((r - 5.7) / 9.9) * 0.68, 0.16, 0.96)
        const streak = Math.sin(r * 3.5 - ang * 2.5) * 0.55
            + Math.sin(r * 6.8 + ang * 4) * 0.28
            + (fbm(r * 0.85, ang * 3.4, 3, 71) - 0.5) * 0.72
        return heatColor(p, base + streak * t * 0.44, bayer(x, y))
    }, 1.5, 16.5), INK)
}

const diskArms: StarPainter = ({ value, colors }) => {
    const p = paletteOf(colors)
    const arms = armsCount(value)
    const sprite = createSprite(BIG)
    const center = BIG / 2
    paintCells(sprite, ({ x, y, dx, dy, dist }) => {
        if (dist < 3.9 || dist > 9.6) return null
        const frac = (dist - 3.9) / 5.7
        if (arms === 0) {
            const d = (bayer(x, y) - 0.5) * 0.16
            return frac + d < 0.34 ? p.cIn : frac + d < 0.7 ? p.cMid : p.cOut
        }
        const ang = Math.atan2(dy, dx)
        const wave = Math.cos(arms * (ang - Math.log(dist / 3.9) * 1.85))
        if (frac > 0.42 && wave < -0.32) return null
        if (wave > 0.42) return frac < 0.45 ? p.hot : p.cIn
        return wave > -0.1 ? p.cMid : p.cOut
    })
    paintCore(sprite, center, center, 2.9, p)
    return outline(sprite, INK)
}

const diskGaps: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const t = smoothAt(at)
    const sprite = createSprite(BIG)
    const gap1 = t * 0.75
    const gap2 = t * 0.68
    const shade = ({ dist, x, y }: DiskCell): number | null => {
        if (gap1 > 0.04 && Math.abs(dist - 5.4) < gap1) return null
        if (gap2 > 0.04 && Math.abs(dist - 8.05) < gap2) return null
        const frac = (dist - 2.9) / 7
        const d = (bayer(x, y) - 0.5) * 0.14
        return frac + d < 0.34 ? p.cIn : frac + d < 0.68 ? p.cMid : p.cOut
    }
    paintTiltedDisk(sprite, 0.35, 0.58, 2.8, 9.9, false, shade)
    paintCore(sprite, BIG / 2, BIG / 2, 3.1, p)
    paintTiltedDisk(sprite, 0.35, 0.58, 2.8, 9.9, true, shade)
    return outline(sprite, INK)
}

const BABY_PLANETS = [
    [16, 10, 0x4de8d0, 0xe8fffb],
    [5, 5, 0xff7399, 0xffe6ee],
    [3, 14, 0x6cb8ff, 0xffffff],
    [14, 3, 0x9bf56c, 0xf0ffe0],
    [13, 17, 0xc996ff, 0xffffff],
] as const

const diskPlanets: StarPainter = ({ value, colors }) => {
    const p = paletteOf(colors)
    const count = planetCount(value)
    const active = BABY_PLANETS.slice(0, count)
    const sprite = createSprite(BIG)
    const center = BIG / 2

    paintCells(sprite, ({ x, y, dist }) => {
        const inRing = (dist >= 4.2 && dist <= 6.1) || (dist >= 7.3 && dist <= 9.6)
        const inBay = active.some(([px, py]) => Math.hypot(x + 0.5 - (px + 1), y + 0.5 - (py + 1)) < 1.85)
        if (!inRing || inBay) return null
        const frac = (dist - 4.2) / 5.4
        return frac + (bayer(x, y) - 0.5) * 0.2 < 0.45 ? p.cMid : p.cOut
    })
    paintCore(sprite, center, center, 2.95, p)

    for (const [px, py, body, gleam] of active) {
        setCell(sprite, px, py, gleam)
        setCell(sprite, px + 1, py, body)
        setCell(sprite, px, py + 1, body)
        setCell(sprite, px + 1, py + 1, body)
    }
    return outline(sprite, INK)
}

const diskSpeed: StarPainter = ({ colors }) => {
    const p = paletteOf(colors)
    return buildStrip(BIG, (phase) => {
        const sprite = createSprite(BIG)
        const spin = phase * TAU
        const shade = ({ dist, along, across }: DiskCell): number => {
            const ang = Math.atan2(across / 0.52, along) - spin
            const dA = Math.hypot(dist - 6.1, wrap(ang / TAU + 0.5) * 6 - 3)
            const dB = Math.hypot(dist - 8.2, wrap((ang - Math.PI * 0.9) / TAU + 0.5) * 7.5 - 3.75)
            if (dA < 1.15 || dB < 1.15) return p.hot
            const wave = Math.cos(2 * (ang - Math.log(dist / 4.4) * 1.4))
            return wave > 0.35 ? p.cIn : wave > -0.25 ? p.cMid : p.cOut
        }
        paintTiltedDisk(sprite, -0.24, 0.52, 4.4, 9.6, false, shade)
        paintCore(sprite, BIG / 2, BIG / 2, 3.1, p)
        paintTiltedDisk(sprite, -0.24, 0.52, 4.4, 9.6, true, shade)
        return outline(sprite, INK)
    })
}

/* Pose & Motion */

const rotation: StarPainter = ({ colors }) => {
    const p = paletteOf(colors)
    const dLon = (a: number, b: number): number => wrap(a - b + 0.5) - 0.5
    return buildStrip(SIZE, (phase) => outline(paintDisc(createSprite(SIZE), RADIUS, ({ column, row, x, y }) => {
        const span = Math.sqrt(Math.max(0.001, 1 - y * y))
        // Minus, so features slide rightward as phase rises
        const lon = wrap(Math.asin(clamp(x / span, -1, 1)) / TAU + 0.5 - phase)
        const arc = (atLon: number, atLat: number): number => Math.hypot(dLon(lon, atLon) * TAU * span, y - atLat)
        const nearSpot = Math.min(
            arc(0.44, -0.38) / 0.22,
            arc(0.55, -0.26) / 0.17,
            arc(0.93, 0.34) / 0.2,
            arc(0.03, 0.44) / 0.16,
        )
        if (nearSpot < 0.62) return p.spot
        if (nearSpot < 1) return p.vein
        if (nearSpot < 1.24) return p.hot
        if (arc(0.73, -0.14) < 0.22) return p.hot
        const wave = Math.sin(lon * TAU * 3 + y * 4) * 0.08 + Math.cos(lon * TAU * 5 - y * 3) * 0.05
        const heat = clamp(0.94 - Math.hypot(x, y) * 0.48 + wave, 0.18, 1)
        return heatColor(p, heat, bayer(column, row))
    }), INK))
}

const churn: StarPainter = ({ colors }) => {
    const p = paletteOf(colors)
    return buildStrip(SIZE, (phase) => {
        const theta = phase * TAU
        const cx = Math.cos(theta)
        const sy = Math.sin(theta)
        return paintSwatch((x, y, nx, ny) => {
            const a = fbm(nx * 2.1 + 3.2 + cx * 0.42, ny * 2.1 + 1.8 + sy * 0.42, 2, 31)
            const b = fbm(nx * 2.8 + 7.4 - sy * 0.38, ny * 2.8 + 5.1 + cx * 0.38, 2, 67)
            const boil = 0.5 + 0.5 * Math.sin(theta + a * TAU * 1.15)
            const boost = 0.16 * (1 - Math.hypot(nx, ny) * 0.7)
            const heat = clamp(a * 0.42 + b * 0.22 + boil * 0.38 + boost - 0.06, 0.08, 1)
            return heatColor(p, heat, bayer(x, y))
        })
    })
}

const pulse: StarPainter = ({ at, colors }) => {
    const p = paletteOf(colors)
    const amp = pulseLevel(at)
    return buildStrip(BIG, (phase) => {
        // Starts at peak swell, the only frame reduced motion shows
        const wave = Math.cos(phase * TAU)
        const radius = 6.2 + wave * amp * 2.7
        const hotShift = -wave * amp * 0.36
        const sprite = paintCells(createSprite(BIG), ({ x, y, dist }) => {
            if (dist <= radius) return heatColor(p, clamp(0.84 - (dist / radius) * 0.46 + hotShift, 0.14, 1), bayer(x, y))
            return amp > 0.2 && wave > 0.35 && Math.abs(dist - (radius + 0.9)) < 0.45 && bayer(x, y) < amp ? p.cOut : null
        })
        if (amp > 0.35 && wave < -0.45) {
            const d = Math.min(6, Math.round((radius + 1.5) * 0.7))
            for (const [x, y] of [[10 - d, 10 - d], [11 + d, 10 - d], [10 - d, 11 + d], [11 + d, 11 + d]] as const) {
                setCell(sprite, x, y, p.hot)
            }
        }
        return outline(sprite, INK)
    })
}

export const STAR_KNOBS = {
    temperature,
    luminosity,
    mix: mixLook,
    scale,
    detail,
    cover,
    threads,
    contrast,
    patches,
    limb,
    warmth,
    hatch,
    outline: starOutline,
    squash,
    poles,
    reach,
    strength,
    activity,
    flares,
    rotation,
    churn,
    pulse,
    'disk-width': diskWidth,
    'disk-thickness': diskThickness,
    'disk-density': diskDensity,
    'disk-detail': diskDetail,
    'disk-arms': diskArms,
    'disk-gaps': diskGaps,
    'disk-planets': diskPlanets,
    'disk-speed': diskSpeed,
} satisfies Record<string, StarPainter>

export type StarKnobName = keyof typeof STAR_KNOBS

export const STRIPS: ReadonlySet<string> = new Set<StarKnobName>(['rotation', 'churn', 'pulse', 'disk-speed'])
/* Loops per STRIP_TIME in slider.ts */
export const stripRate = (name: string, value: number): number => name === 'churn' ? value / 4 : name === 'pulse' ? Number(value > 0) * 1.5 : value

export const starKnobPicture = (name: string, { at, value, colors }: StarKnobLook): string => {
    const palette = colors.join()
    switch (name) {
        case 'rotation':
        case 'churn':
        case 'disk-speed':
            return palette
        case 'pulse':
            return `${pulseLevel(at)}|${palette}`
        case 'detail':
            return `${detailStep(value)}|${palette}`
        case 'disk-arms':
            return `${armsCount(value)}|${palette}`
        case 'disk-planets':
            return `${planetCount(value)}|${palette}`
        default:
            return `${Math.round(clamp(at, 0, 1) * 360)}|${palette}`
    }
}
