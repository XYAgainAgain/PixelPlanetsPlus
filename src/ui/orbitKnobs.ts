import { clamp } from './color'
import { INK, TAU, band, createKnobSet, paintCells, type Draw as KnobDraw } from './knobSet'
import { bayer, createSprite, isEvenCell, setCell, type Sprite } from './pixelArt'

const PLATE = [0x1e2540, 0x2d375e] as const
const PATH = 0x6a7cb0
const OPEN = 0.75

interface StarTone {
    readonly light: number
    readonly mid: number
    readonly dark: number
    readonly ramp: readonly [number, number, number]
}

const toneOf = (light: number, mid: number, dark: number): StarTone => ({ light, mid, dark, ramp: [dark, mid, light] })

const orbitPalette = (colors: readonly number[]) => {
    const [a0, a1, a2, b0, b1, b2, c0 = b0, c1 = b1, c2 = b2] = colors
    return { a: toneOf(a0, a1, a2), b: toneOf(b0, b1, b2), c: toneOf(c0, c1, c2) }
}
type Palette = ReturnType<typeof orbitPalette>
type Draw = KnobDraw<Palette>

interface StarSpot {
    readonly cx: number
    readonly cy: number
    /* Whole pixel width; odd centers snap to .5, even to .0 */
    readonly d: number
    readonly tone: StarTone
    readonly dir?: number
    readonly bulge?: number
}

const snap = (coord: number, d: number): number => (d & 1) === 1 ? Math.floor(coord) + 0.5 : Math.round(coord)

const paintStar = (sprite: Sprite, { cx, cy, d, tone, dir = 0, bulge = 0 }: StarSpot): void => {
    const [sx, sy] = [snap(cx, d), snap(cy, d)]
    if (d <= 1) {
        const [gx, gy] = [Math.floor(sx), Math.floor(sy)]
        if (gx >= 1 && gy >= 1 && gx < sprite.width - 1 && gy < sprite.height - 1) setCell(sprite, gx, gy, tone.light)
        return
    }
    // A full disc six cells wide reads as a square
    const r = d === 6 ? 2.8 : d / 2 - 0.06
    paintCells(sprite, ({ dx, dy }) => {
        const [nx, ny] = [dx / r, dy / r]
        const pull = bulge > 0 && nx * dir > 0 ? nx * dir : 0
        const ux = pull > 0 ? nx / (1 + bulge * 0.12) : nx
        const uy = pull > 0 ? ny * (1 + bulge * 0.48 * Math.min(1, pull)) : ny
        const u = Math.hypot(ux, uy)
        if (u > 1) return null
        // Local coords keep the dither and light heart steady as a star moves
        const [lx, ly] = [Math.floor(dx + 16), Math.floor(dy + 16)]
        if (d === 2) return isEvenCell(lx, ly) ? tone.light : tone.mid
        const dither = d >= 7 ? bayer(lx, ly) : isEvenCell(lx, ly) ? 0.35 : 0.65
        return band(tone.ramp, 1.06 - u * u * 1.18, dither)
    }, sx, sy)
}

const paintPlate = (sprite: Sprite, levelAt: (x: number, y: number) => number | null): void => {
    const inside = (x: number, y: number): boolean => x >= 1 && y >= 1 && x < sprite.width - 1 && y < sprite.height - 1 && levelAt(x, y) !== null
    paintCells(sprite, ({ x, y }) => {
        const level = levelAt(x, y)
        if (level === null) return null
        if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) return PATH
        return band(PLATE, level, bayer(x, y))
    })
}

const paintOrbit = (sprite: Sprite, levelAt: (x: number, y: number) => number | null, stars: readonly StarSpot[]): void => {
    paintPlate(sprite, levelAt)
    const front = createSprite(sprite.width)
    for (const star of stars) paintStar(front, star)
    const at = (x: number, y: number): number => x >= 0 && y >= 0 && x < sprite.width && y < sprite.height ? front.cells[y * sprite.width + x] : -1
    paintCells(sprite, ({ x, y }) => {
        const star = at(x, y)
        if (star >= 0) return star
        if (sprite.cells[y * sprite.width + x] < 0) return null
        return at(x - 1, y) >= 0 || at(x + 1, y) >= 0 || at(x, y - 1) >= 0 || at(x, y + 1) >= 0 ? INK : null
    })
}

const ellipseLevel = (ex: number, ey: number, rx: number, ry: number) => (x: number, y: number): number | null => {
    const u = Math.hypot((x + 0.5 - ex) / rx, (y + 0.5 - ey) / ry)
    return u > 1 ? null : u * u
}

const distance: Draw = ({ sprite, p, t }) => {
    const c = sprite.width / 2
    const dA = Math.round(11 - t * 6)
    const dB = Math.round(9 - t * 5)
    const rx = 5.2 + t * 3.6
    const bulge = clamp(1 - t / 0.22, 0, 1)
    paintOrbit(sprite, ellipseLevel(c, c, rx, rx * OPEN), [
        { cx: 1 + dA / 2, cy: c, d: dA, tone: p.a, dir: 1, bulge },
        { cx: sprite.width - 1 - dB / 2, cy: c, d: dB, tone: p.b, dir: -1, bulge },
    ])
}

const THIRD_ANGLE = -0.64
const THIRD_A = [6, 5, 5, 4, 4, 4] as const
const THIRD_B = [4, 4, 4, 2, 2, 2] as const
const third: Draw = ({ sprite, p, t }) => {
    const c = sprite.width / 2
    const step = Math.round(t * 5)
    const [dA, dB] = [THIRD_A[step], THIRD_B[step]]
    const rx = 6.3 + t * 3.1
    const ry = rx * OPEN
    paintOrbit(sprite, ellipseLevel(c, c, rx, ry), [
        { cx: 10 - dA / 2, cy: c, d: dA, tone: p.a },
        { cx: 11 + dB / 2, cy: c, d: dB, tone: p.b },
        { cx: c + rx * Math.cos(THIRD_ANGLE), cy: c + ry * Math.sin(THIRD_ANGLE), d: 4, tone: p.c },
    ])
}

const stretch: Draw = ({ sprite, p, t }) => {
    const ey = 10.5
    paintOrbit(sprite, ellipseLevel(11.5 + t * 0.8, ey, 9.1 - t * 0.6, 9.1 - t * 4.8), [
        { cx: 11.5 - t, cy: ey, d: 7, tone: p.a },
        { cx: 3.5, cy: ey, d: 5, tone: p.b },
    ])
}

// [x, y, startAt, bright]
const SPLASH = [[17, 9, 0.32, true], [19, 10, 0.48, false], [15, 8, 0.64, true], [18, 7, 0.78, false], [20, 11, 0.9, false]] as const
const STREAM_CURVE = Array.from({ length: 25 }, (_, i) => {
    const [s, inv] = [i / 24, 1 - i / 24]
    return [inv * inv * 8.8 + 2 * inv * s * 12.8 + s * s * 16.5, inv * inv * 13.2 + 2 * inv * s * 9.2 + s * s * 11.6, s] as const
})

const stream: Draw = ({ sprite, p, t }) => {
    if (t > 0) {
        const baseHalf = 0.62 + t * 1.23
        paintCells(sprite, ({ x, y }) => {
            const [px, py] = [x + 0.5, y + 0.5]
            let [bestD, bestS] = [Infinity, 0]
            for (const [cx, cy, s] of STREAM_CURVE) {
                const d = Math.hypot(px - cx, py - cy)
                if (d < bestD) [bestD, bestS] = [d, s]
            }
            const half = baseHalf * (1 - 0.18 * Math.sin(bestS * Math.PI))
            if (bestD > half) return null
            const core = 1 - (bestD / half) ** 2
            return band(p.a.ramp, (0.25 + t * 0.85) * core + Math.max(0, bestS - 0.72) * 0.9, bayer(x, y))
        })
    }
    paintStar(sprite, { cx: 5, cy: 13.5, d: 8, tone: p.a, dir: 1, bulge: 0.6 })
    paintStar(sprite, { cx: 17.5, cy: 13.5, d: 5, tone: p.b })
    if (t <= 0) return
    const splashR = 0.65 + t * 1.45
    paintCells(sprite, ({ x, y, dist }) => dist > splashR ? null : band(p.a.ramp, 1.12 - (dist / splashR) * 0.85, bayer(x, y)), 16.5, 11.6)
    for (const [sx, sy, start, bright] of SPLASH) if (t >= start) setCell(sprite, sx, sy, bright ? p.a.light : p.a.mid)
}

const size: Draw = ({ sprite, p, t }) => {
    const c = sprite.width / 2
    const rA = 6.94
    const dB = 4 + Math.round(t * 8) * 2
    const rB = dB / 2 - 0.06
    const inB = (x: number, y: number): boolean => Math.hypot(x + 0.5 - c, y + 0.5 - c) <= rB
    paintCells(sprite, ({ x, y, dist }) => {
        if (dist > rA || inB(x, y)) return null
        if (inB(x - 1, y) || inB(x + 1, y) || inB(x, y - 1) || inB(x, y + 1)) return INK
        const u = dist / rA
        return band([p.a.dark, p.a.mid], clamp((1 - u * u) * 0.85, 0, 1), bayer(x, y))
    }, c, c)
    paintStar(sprite, { cx: c, cy: c, d: dB, tone: p.b })
}

const EIGHT_X = [[1, -1.1008412], [5, 0.025392], [7, 0.0058761], [11, -0.0004231], [13, -0.000123]] as const
const EIGHT_Y = [[2, -0.33881], [4, -0.0559641], [8, 0.0030043], [10, 0.0008059]] as const
const sumTerms = (terms: readonly (readonly [number, number])[], share: number): number =>
    terms.reduce((total, [wave, amp]) => total + amp * Math.sin(TAU * wave * share), 0)

const EIGHT_STEPS = 64
const EIGHT_QUARTER = Array.from({ length: EIGHT_STEPS + 1 }, (_, i) => {
    const share = i / EIGHT_STEPS * 0.25
    return [-sumTerms(EIGHT_X, share), -sumTerms(EIGHT_Y, share)] as const
})
const EIGHT_MAX_X = EIGHT_QUARTER[EIGHT_STEPS][0]
const EIGHT_SIZES = [1, 2, 4, 5, 6, 7] as const

const eightHeight = (ax: number): number => {
    if (ax > EIGHT_MAX_X) return -1
    let i = 0
    while (i < EIGHT_STEPS - 1 && EIGHT_QUARTER[i + 1][0] < ax) i++
    const [x0, y0] = EIGHT_QUARTER[i]
    const [x1, y1] = EIGHT_QUARTER[i + 1]
    return y0 + (y1 - y0) * (x1 > x0 ? (ax - x0) / (x1 - x0) : 0)
}

const eight: Draw = ({ sprite, p, t }) => {
    const c = sprite.width / 2
    const [scaleX, scaleY] = [8.4, 14.8]
    const d = EIGHT_SIZES[Math.round(t * 5)]
    const edge = d / 2 + 1
    const levelAt = (x: number, y: number): number | null => {
        const ax = Math.abs(x + 0.5 - c) / scaleX
        const h = eightHeight(ax) * scaleY
        if (h < 0) return null
        const ay = Math.abs(y + 0.5 - c)
        return ay > h ? null : Math.max(h > 0 ? ay / h : 1, (ax / EIGHT_MAX_X) ** 3)
    }
    const tones = [p.a, p.b, p.c] as const
    paintOrbit(sprite, levelAt, tones.map((tone, i) => {
        const share = i / 3
        const cx = clamp(c + sumTerms(EIGHT_X, share) * scaleX, edge, sprite.width - edge)
        const cy = c + sumTerms(EIGHT_Y, share) * scaleY
        return { cx, cy, d, tone }
    }))
}

export const { STAR_KNOBS, STRIPS, stripRate, starKnobPicture } = createKnobSet(orbitPalette, {
    distance: { draw: distance },
    third: { draw: third, size: 21 },
    stretch: { draw: stretch },
    stream: { draw: stream },
    size: { draw: size },
    eight: { draw: eight, size: 21 },
})
