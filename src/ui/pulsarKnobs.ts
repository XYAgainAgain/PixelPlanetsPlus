import { clamp } from './color'
import { bayer, createSprite, outline, setCell, type Sprite } from './pixelArt'
import { BIG, INK, TAU, buildStrip, paintCells, smoothAt, type StarKnobLook, type StarPainter } from './starKnobs'

const RADIAN = Math.PI / 180

const pulsarPalette = (colors: readonly number[]) => {
    const [core, star, shade, halo, beam, beamMiddle, beamDeep, field, fieldMiddle, fieldDeep, spark] = colors
    return {
        core, halo, star, beam, beamMiddle, beamDeep, field, fieldMiddle, fieldDeep, spark,
        ball: [halo, shade, star, core],
        beams: [beamDeep, beamMiddle, beam, core],
        dimFields: [fieldDeep, fieldMiddle, field],
        fields: [fieldDeep, fieldMiddle, field, spark],
    }
}
type Palette = ReturnType<typeof pulsarPalette>

interface Scene {
    readonly sprite: Sprite
    readonly p: Palette
    /* The slider through the knob's step: 0–1 unless the step is whole */
    readonly t: number
    readonly phase: number
}
type Draw = (scene: Scene) => void

const band = (stops: readonly number[], level: number, dither: number): number => {
    const scaled = clamp(level, 0, 1) * (stops.length - 1)
    const base = Math.floor(scaled)
    return stops[base + (scaled - base > dither ? 1 : 0)]
}

const ease = (value: number): number => {
    const t = clamp(value, 0, 1)
    return t * t * (3 - 2 * t)
}

const wrapAngle = (angle: number): number => {
    const wrapped = (angle + Math.PI) % TAU
    return wrapped < 0 ? wrapped + Math.PI : wrapped - Math.PI
}

const putInner = (sprite: Sprite, x: number, y: number, color: number): void => {
    if (x >= 1 && y >= 1 && x < sprite.width - 1 && y < sprite.height - 1) setCell(sprite, Math.floor(x), Math.floor(y), color)
}

/* Runs from one distance to another along an angle through (cx, cy) */
const paintRay = (sprite: Sprite, cx: number, cy: number, angle: number, from: number, to: number, color: number): void => {
    const steps = Math.ceil((to - from) * 2)
    for (let i = 0; i <= steps; i++) {
        const along = from + (to - from) * i / steps
        putInner(sprite, cx + Math.cos(angle) * along, cy + Math.sin(angle) * along, color)
    }
}

const paintBall = (sprite: Sprite, p: Palette, radius: number, hot = 0, cx = sprite.width / 2, cy = cx): void => {
    paintCells(sprite, ({ x, y, dist }) => {
        if (dist > radius) return null
        if (radius <= 1.8) return dist < radius * 0.55 ? p.core : p.star
        return band(p.ball, 1 - dist / radius * (0.64 - hot * 0.32) + hot * 0.28, bayer(x, y))
    }, cx, cy)
}

/* frac runs from pole to pole */
const paintLoops = (sprite: Sprite, reach: number, yScale: number, shade: (frac: number) => number): void => {
    const center = sprite.width / 2
    for (const side of [-1, 1]) for (let step = 0; step <= 160; step++) {
        const frac = step / 160
        const sin = Math.sin(frac * Math.PI)
        const out = sin * sin * reach
        putInner(sprite, center + side * out * sin, center - out * Math.cos(frac * Math.PI) * yScale, shade(frac))
    }
}

/* Fills between two loops; shell is the reach of the loop through a cell */
const paintShells = (sprite: Sprite, from: number, to: number, yScale: number, shade: (shell: number, dither: number) => number | null): void => {
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const shell = Math.hypot(dx, dy / yScale) ** 3 / (dx * dx)
        return shell < from || shell > to ? null : shade(shell, bayer(x, y))
    })
}

const paintBeams = (sprite: Sprite, p: Palette, angle: number, length: number, foot: number, spread: number): void => {
    const [cos, sin, center] = [Math.cos(angle), Math.sin(angle), sprite.width / 2]
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const along = Math.abs(dx * cos + dy * sin)
        const edge = Math.abs(dy * cos - dx * sin) / (foot + along * spread)
        return along > length || edge > 1 ? null : band(p.beams, (1 - edge * 0.84) * (1 - along / length * 0.52), bayer(x, y))
    })
    // The cells of a narrow beam have gaps
    if (spread < 0.14) {
        paintRay(sprite, center, center, angle, -length, length, p.beam)
        paintRay(sprite, center, center, angle, -length * 0.55, length * 0.55, p.core)
    }
}

const paintAround = (sprite: Sprite, x: number, y: number, color: number): void => {
    const center = sprite.width >> 1
    for (const [dx, dy] of [[x, y], [-y, x], [-x, -y], [y, -x]]) setCell(sprite, center + dx, center + dy, color)
}

const HOURGLASS = 8.8
/* The middle and half width at u, from the ball (0) to a mouth (1) */
type Walls = (u: number, sign: number) => readonly [middle: number, half: number]
interface HourglassCell {
    readonly x: number
    readonly y: number
    readonly u: number
    readonly sign: number
    readonly across: number
    readonly half: number
}

const bell = (u: number, flare: number): number => 1.25 + flare * (1 - Math.cos(u * 1.5))
const lipAt = (across: number): number => 1 - 0.09 * (1 - across * across)

const paintHourglass = (sprite: Sprite, walls: Walls, shade: (cell: HourglassCell) => number | null, tilt = 0): void => {
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)]
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const [wide, high] = [dx * cos + dy * sin, dy * cos - dx * sin]
        const [u, sign] = [Math.abs(high) / HOURGLASS, Math.sign(high)]
        const [middle, half] = walls(u, sign)
        const across = (wide - middle) / Math.max(0.62, half)
        return Math.abs(across) > 1 || u > lipAt(across) ? null : shade({ x, y, u, sign, across, half })
    })
}

const traceWalls = (sprite: Sprite, walls: Walls, shade: (u: number, side: number) => number): void => {
    const center = sprite.width / 2
    for (let step = 0; step <= 96; step++) {
        const dy = (step / 48 - 1) * HOURGLASS
        const u = Math.abs(dy) / HOURGLASS
        const [middle, half] = walls(u, Math.sign(dy))
        for (const side of [-1, 1]) putInner(sprite, center + middle + side * half, center + dy, shade(u, side))
    }
}

/* Pulsar */

const spin: Draw = ({ sprite, p, t: smear, phase }) => {
    const [sinLean, cosLean, sinTip, cosTip] = [Math.sin(40 * RADIAN), Math.cos(40 * RADIAN), Math.sin(20 * RADIAN), Math.cos(20 * RADIAN)]
    const length = 9.3
    const full = smear === 1
    const samples = full ? 24 : 1 + Math.round(smear * 18)
    const span = full ? TAU : smear * TAU * 0.88
    const back = new Float32Array(BIG * BIG)
    const front = new Float32Array(BIG * BIG)

    for (let k = 0; k < samples; k++) {
        const frac = k / samples
        const phi = phase * TAU - frac * span
        const weight = full ? 0.62 + 0.38 * Math.max(0, Math.cos(frac * TAU)) : 1 - frac * (0.72 - 0.32 * smear)
        for (const sign of [1, -1]) {
            const [by, bz] = [sign * cosLean, sign * sinLean * Math.sin(phi)]
            const depth = by * sinTip + bz * cosTip
            const [tx, ty] = [sign * sinLean * Math.cos(phi) * length, (bz * sinTip - by * cosTip) * length]
            const target = depth < 0 ? back : front
            const size = Math.hypot(tx, ty)
            // Not paintCells: this runs up to 48 times per frame of the strip
            for (let y = 1; y < BIG - 1; y++) for (let x = 1; x < BIG - 1; x++) {
                const [dx, dy] = [x + 0.5 - BIG / 2, y + 0.5 - BIG / 2]
                const u = (dx * tx + dy * ty) / (size * size)
                const away = Math.abs(dx * ty - dy * tx) / size
                const half = 0.78 + u * 1.42 + Math.max(0, depth) * 0.42
                if (u < 0.14 || u > 1 || away > half) continue
                const light = (1 - away / half * 0.78) * (1 - u * 0.42) * weight * (0.84 + depth * 0.22)
                const cell = y * BIG + x
                const held = Math.max(target[cell], light)
                target[cell] = smear > 0.45 ? Math.min(1.05, held + light * 0.07) : held
            }
        }
    }

    const paintLight = (light: Float32Array, hole: number): void => {
        paintCells(sprite, ({ x, y, dist }) => {
            const level = light[y * BIG + x]
            return level > 0.1 && dist >= hole ? band(p.beams, level, bayer(x, y)) : null
        })
    }
    paintLight(back, 0)
    paintBall(sprite, p, 2.5, smear * 0.2)
    paintLight(front, 2.1)
}

const lean: Draw = ({ sprite, p, t: degrees }) => {
    const center = sprite.width / 2
    const angle = degrees * RADIAN
    const last = sprite.height - 2
    for (let y = 1; y <= last; y++) {
        if (y === 1 || y === last) setCell(sprite, 10, y, p.field)
        else if (y % 3 !== 1) setCell(sprite, 10, y, p.fieldMiddle)
    }
    if (degrees >= 12) {
        const steps = Math.max(4, Math.round(degrees / 6))
        for (let i = 1; i < steps; i++) {
            const a = i / steps * angle
            putInner(sprite, center + Math.sin(a) * 5.2, center - Math.cos(a) * 5.2, i % 2 === 0 ? p.field : p.fieldMiddle)
        }
    }
    paintBeams(sprite, p, angle - Math.PI / 2, 7.6, 0.72, 0.14)
    paintBall(sprite, p, 2.5)
}

const radius: Draw = ({ sprite, p, t }) => {
    const ball = 1.6 + t * 4.5
    paintLoops(sprite, 6.5, 1.75, () => p.fieldDeep)
    paintLoops(sprite, 9.2, 1.75, (frac) => Math.abs(frac - 0.5) < 0.08 ? p.field : p.fieldMiddle)
    if (ball >= 2.8) paintCells(sprite, ({ x, y, dist }) => dist <= ball + 1 && bayer(x, y) < 0.55 ? p.halo : null)
    paintBall(sprite, p, ball)
}

const pulse: Draw = ({ sprite, p, t, phase }) => {
    const [sinTip, cosTip, sinRoll, cosRoll] = [Math.sin(40 * RADIAN), Math.cos(40 * RADIAN), Math.sin(18 * RADIAN), Math.cos(18 * RADIAN)]
    const length = 9.2
    // Peaks at phase 0, the only frame reduced motion shows
    const flare = t * ease(phase <= 0.5 ? 1 - phase / 0.42 : 1 + (phase - 1) / 0.15)
    const ball = 3.2 + flare * 1.5
    const halo = 4.5 + flare * 4.2

    paintCells(sprite, ({ x, y, dist }) => {
        const glow = (1 - (dist - ball) / (halo - ball)) * (0.28 + flare * 0.85)
        const d = bayer(x, y)
        return glow < 0.18 + d * 0.25 ? null : band([p.halo, p.beamDeep, p.beamMiddle, p.beam], glow, d)
    })

    // Half a turn per loop, because the beams are alike
    const paintBeam = (sign: number, front: boolean): void => {
        const [bx, bz] = [sign * Math.sin(phase * Math.PI), sign * Math.cos(phase * Math.PI)]
        if (bz >= 0 !== front) return
        const by = -bz * sinTip
        const [tx, ty] = [(bx * cosRoll - by * sinRoll) * length, (bx * sinRoll + by * cosRoll) * length]
        const size = Math.hypot(tx, ty)
        paintCells(sprite, ({ x, y, dx, dy, dist }) => {
            const u = (dx * tx + dy * ty) / (size * size)
            const away = Math.abs(dx * ty - dy * tx) / size
            const half = 0.72 + (1 - u) * 0.55
            if (dist < ball - 0.7 || u < 0.22 || u > 1 || away > half) return null
            return band(p.beams, Math.max(0.12, (1 - away / half * 0.74) * (1 - u * 0.52) * (0.86 + bz * cosTip * 0.16)), bayer(x, y))
        })
    }
    for (const sign of [1, -1]) paintBeam(sign, false)

    const diagonal = Math.round(clamp((flare - 0.28) / 0.72, 0, 1) * 5)
    for (let s = 1; s <= diagonal; s++) paintAround(sprite, s, s, s <= 2 ? p.beam : s <= 3 ? p.beamMiddle : p.beamDeep)
    const arm = Math.round(flare * 9)
    for (let s = 1; s <= arm; s++) {
        const frac = s / arm
        paintAround(sprite, s, 0, frac < 0.38 ? p.core : frac < 0.68 ? p.beam : frac < 0.88 ? p.beamMiddle : p.beamDeep)
        if (s <= Math.floor(arm * 0.58) && flare > 0.32) for (const side of [-1, 1]) paintAround(sprite, s, side, s <= 3 ? p.beam : p.beamMiddle)
    }

    paintBall(sprite, p, ball, flare * 0.85)
    for (const sign of [1, -1]) paintBeam(sign, true)
}

const shutter: Draw = ({ sprite, p, t: steps }) => {
    const span = steps / 24 * 100 * RADIAN
    paintCells(sprite, ({ x, y, dx, dy, dist }) => {
        // Both beams at once
        const lag = (BEAM_ANGLE - Math.atan2(dy, dx) + TAU) % Math.PI
        return dist > 9.8 || lag >= span ? null : band([p.beamDeep, p.beamMiddle, p.beam], 1 - lag / span, bayer(x, y))
    })
    paintBeams(sprite, p, BEAM_ANGLE, 13, 0.75, 0.05)
    paintBall(sprite, p, 2.5)
}

/* Magnetic Field */

const field: Draw = ({ sprite, p, t }) => {
    paintShells(sprite, 5.2, 9.2, 1.75, (shell, d) => {
        const light = (t - 0.15) / 0.85 * (1 - Math.abs((shell - 7.2) / 2.6) * 0.45)
        return light < 0.22 + d * 0.55 ? null : light > 0.68 + d * 0.25 ? p.fieldMiddle : p.fieldDeep
    })
    const dash = (frac: number, count: number): number => (Math.floor(frac * count) & 1) * 0.5 + 0.25
    paintLoops(sprite, 6.4, 1.75, (frac) => band(p.dimFields, t * 0.82 + Math.sin(frac * Math.PI) * 0.12, dash(frac, 40)))
    paintLoops(sprite, 9.2, 1.75, (frac) => {
        const away = Math.abs(frac - 0.5)
        return away < 0.12 * ((t - 0.62) / 0.38) ? p.spark : band(p.dimFields, t * 0.96 + (away < 0.2 ? 0.08 * t : 0), dash(frac, 48))
    })
    paintBall(sprite, p, 2.6, t * 0.2)
}

const magnetosphere: Draw = ({ sprite, p, t }) => {
    const reach = 4.2 + t * 5.2
    paintLoops(sprite, reach * 0.72, 1.72, () => p.fieldMiddle)
    paintLoops(sprite, reach, 1.72, (frac) => Math.abs(frac - 0.5) < 0.06 ? p.spark : p.field)
    paintBall(sprite, p, 2.3)
}

const spread: Draw = ({ sprite, p, t }) => {
    const outer = 9.3
    const inner = outer - (outer - 2.15) * t ** 1.25
    if (t > 0.04) {
        paintShells(sprite, inner, outer, 1.88, (shell, d) => {
            const frac = (shell - inner) / Math.max(0.5, outer - inner)
            return band(p.dimFields, Math.min(0.78, 0.26 + frac * 0.38 + Math.cos((outer - shell) * 3.2) * 0.14), d)
        })
    }
    for (const reach of [outer, 7.6, 5.9, 4.2, 2.5]) {
        if (reach >= inner - 0.15) paintLoops(sprite, reach, 1.88, () => reach === outer ? p.field : p.fieldMiddle)
    }
    if (inner < outer - 0.6) paintLoops(sprite, inner, 1.88, () => p.field)
    paintBall(sprite, p, 2)
}

const twist: Draw = ({ sprite, p, t }) => {
    const center = BIG / 2
    const paintStrands = (front: boolean): void => {
        for (let strand = 0; strand < 6; strand++) for (let step = 0; step <= 110; step++) {
            const s = step / 110
            const theta = 0.14 + (Math.PI - 0.28) * s
            const rho = Math.sin(theta) ** 1.55 * 7.6
            const phi = strand / 6 * TAU + 0.28 + (s - 0.5) * t * TAU * 1.15
            const z = Math.sin(phi) * rho
            if (z >= 0 !== front) continue
            const color = !front ? p.fieldDeep : z > rho * 0.72 && Math.abs(s - 0.5) < 0.36 ? p.spark : z > rho * 0.22 ? p.field : p.fieldMiddle
            putInner(sprite, center + Math.cos(phi) * rho, center - Math.cos(theta) * 8.6, color)
        }
    }
    paintStrands(false)
    paintBall(sprite, p, 2.5)
    paintStrands(true)
}

// One per quarter, so that none touch: [startAt, span, path, fork]
const ARCS = [
    [-0.18, 0.56, [[14, 5], [16, 3], [17, 6], [19, 7]], [18, 2]],
    [0.18, 0.48, [[7, 16], [5, 18], [4, 15], [2, 14]], [3, 19]],
    [0.44, 0.42, [[7, 5], [5, 3], [4, 6], [2, 8]], [3, 2]],
    [0.66, 0.34, [[14, 16], [16, 18], [17, 15], [19, 13]], [18, 19]],
] as const

const arcs: Draw = ({ sprite, p, t }) => {
    paintLoops(sprite, 6.2, 1.85, () => p.fieldDeep)
    paintLoops(sprite, 9.2, 1.85, (frac) => Math.abs(frac - 0.5) < 0.14 ? p.fieldMiddle : p.fieldDeep)

    const paintSpark = ([x0, y0]: readonly [number, number], [x1, y1]: readonly [number, number], part: number): void => {
        let [x, y] = [x0, y0]
        const [toX, toY] = [Math.round(x0 + (x1 - x0) * part), Math.round(y0 + (y1 - y0) * part)]
        const [wide, high] = [Math.abs(toX - x), Math.abs(toY - y)]
        let error = wide - high
        setCell(sprite, x, y, p.spark)
        while (x !== toX || y !== toY) {
            const twice = error * 2
            if (twice > -high) { error -= high; x += Math.sign(toX - x) }
            if (twice < wide) { error += wide; y += Math.sign(toY - y) }
            setCell(sprite, x, y, p.spark)
        }
    }
    for (const [start, span, path, fork] of ARCS) {
        const amp = clamp((t - start) / span, 0, 1)
        for (let i = 0; i < amp * 3; i++) paintSpark(path[i], path[i + 1], Math.min(1, amp * 3 - i))
        if (amp > 0.72) paintSpark(path[1], fork, 1)
    }
    paintBall(sprite, p, 2.2, t * 0.2)
}

interface SwooshCell {
    // −1 to 1 from tip to tip
    readonly u: number
    readonly bulge: number
    readonly across: number
    readonly dither: number
}
/* Degrees */
type Swoosh = readonly [middle: number, halfSpan: number]

const paintSwooshes = (sprite: Sprite, p: Palette, swooshes: readonly Swoosh[], shade: (cell: SwooshCell) => number, swell = 3.1): void => {
    paintCells(sprite, ({ x, y, dx, dy, dist }) => {
        const dither = bayer(x, y)
        for (const [middle, halfSpan] of swooshes) {
            const u = wrapAngle(Math.atan2(dy, dx) - middle * RADIAN) / (halfSpan * RADIAN)
            if (Math.abs(u) > 1) continue
            const bulge = Math.cos(u * Math.PI * 0.5) ** 0.7
            const [inner, outer] = [6.1 + (1 - bulge) * 1.4, 6.5 + bulge * swell]
            if (dist < inner || dist > outer) continue
            return shade({ u, bulge, across: 1 - Math.abs((dist - inner) / Math.max(0.2, outer - inner) - 0.58) * 1.8, dither })
        }
        return dist < 5.1 || dist > 6.2 ? null : dither < 0.72 ? p.fieldDeep : p.fieldMiddle
    })
    paintBall(sprite, p, 2.3)
}

const SWEEP_ANGLE = -40
const SWEEP_SETS: readonly (readonly Swoosh[])[] = [
    [],
    [[SWEEP_ANGLE, 58]],
    [[-35, 52], [145, 52]],
    [[-90, 44], [30, 44], [150, 44]],
]

const sweeps: Draw = ({ sprite, p, t: count }) => {
    paintSwooshes(sprite, p, SWEEP_SETS[count], ({ u, bulge, across, dither }) => band(p.fields, 0.22 + bulge * 0.48 + u * 0.24 + across * 0.25, dither))
}

const sweepWidth: Draw = ({ sprite, p, t }) => {
    paintSwooshes(sprite, p, [[SWEEP_ANGLE, 24 + t * 64]], ({ across, dither }) => band(p.dimFields, 0.72 + across * 0.2, dither), 1.8 + t)
}

const sweepLight: Draw = ({ sprite, p, t }) => {
    const glow = clamp((t - 0.6) / 0.4, 0, 1)
    if (glow > 0) paintSwooshes(sprite, p, [[SWEEP_ANGLE, 52 + glow * 22]], ({ across, dither }) => band(p.dimFields, 0.3 + glow * 0.3 + across * 0.3, dither), 2.4 + glow * 2.8)
    paintSwooshes(sprite, p, [[SWEEP_ANGLE, 52]], ({ bulge, across, dither }) =>
        band([...p.fields, p.core], t * (0.55 + bulge * 0.25 + across * 0.3), dither), 2.4)
}

/* Emission Beams */

const BEAM_ANGLE = -42 * RADIAN
const beamWidth: Draw = ({ sprite, p, t: degrees }) => {
    const t = (degrees - 4) / 36
    paintBeams(sprite, p, BEAM_ANGLE, 12.2, 0.55 + t * 0.6, 0.04 + t * 0.54)
    paintBall(sprite, p, 2.5)
}

const beamLength: Draw = ({ sprite, p, t }) => {
    const [cos, sin, center] = [Math.cos(BEAM_ANGLE), Math.sin(BEAM_ANGLE), BIG / 2]
    const length = 7.6 + t * 5.8
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const along = Math.abs(dx * cos + dy * sin)
        const left = clamp((length - along) / 4, 0, 1)
        const edge = Math.abs(dy * cos - dx * sin) / (2.1 * left ** 0.6)
        return along >= length || edge > 1 ? null : band(p.beams, 0.2 + left * 0.3 - edge * 0.14, bayer(x, y))
    })
    paintRay(sprite, center, center, BEAM_ANGLE, 1 - length, length - 1, p.beam)
    paintRay(sprite, center, center, BEAM_ANGLE, 2.5 - length, length - 2.5, p.core)
    paintBall(sprite, p, 3)
}

// Along the jet at 0 and at 1, then across it
const CLUMPS = [[4.6, 4.9, 0], [7.6, 8.7, -0.4], [11.2, 13.2, 0.6], [15.2, 18.4, -0.3]] as const

const grain: Draw = ({ sprite, p, t }) => {
    const [cx, cy] = [4.2, 17.8]
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const [along, across] = [(dx - dy) * Math.SQRT1_2, (dx + dy) * Math.SQRT1_2]
        const half = 0.8 + along * 0.23
        const edge = Math.abs(across) / half
        if (along < 0 || edge > 1) return null
        const clump = Math.max(...CLUMPS.map(([from, to, side], i) =>
            1 - Math.hypot((along - from - (to - from) * t) / (1.9 + i * 0.35), (across - side) / (half * (1.9 - t * 0.8)))))
        const end = clamp((21 - along - edge * edge * 3) / 11, 0, 1)
        const level = (1 - edge * 0.55) * 0.95 * (end + (1 - end) * t * 0.7) + (clump * 1.6 - 0.75) * t
        const d = bayer(x, y)
        return level < 0.1 + d * (0.18 + (1 - end) * (1 - t) * 0.2) ? null : band(p.beams, level, d)
    }, cx, cy)
    paintBall(sprite, p, 2.4, 0, cx, cy)
}

const glow: Draw = ({ sprite, p, t }) => {
    paintHourglass(sprite, (u) => [0, bell(u, 7)], ({ x, y, u, sign, across, half }) => {
        const blade = (1 - Math.abs(across + sign * 0.46) / Math.max(0.78 / half, 0.22)) * (1 - u * 0.2)
        const wall = Math.abs(across) > 0.8 ? 0.16 : 0
        return band([INK, ...p.beams], Math.max(0.12 + wall, (0.9 - u * 0.18 + wall) * t, blade * (1 - t * 0.16)), bayer(x, y))
    })
    paintBall(sprite, p, 1.85, 0.25)
}

const CROSSING = 0.56
const wobble: Draw = ({ sprite, p, t }) => {
    const twisted = Math.max(t * 0.8, ease((t - 0.4) / 0.25))
    const eye = ease((t - 0.45) / 0.22)
    const walls: Walls = (u, sign) => {
        // Both shapes end at one width, so the mouths stay open
        const ribbon = u < CROSSING ? 0.5 + eye * (1.3 + t * 1.2) * Math.sin(u / CROSSING * Math.PI) : bell(1, 5.2) * ((u - CROSSING) / (1 - CROSSING)) ** 0.85
        const half = bell(u, 5.2) * (1 - twisted) + ribbon * twisted
        return [t * (0.45 * Math.sin(u * 4.2 * sign + 0.4) * u - 1.9 * sign * u ** 1.15), half]
    }
    paintHourglass(sprite, walls, ({ x, y, u, across, half }) => {
        if (u < CROSSING && Math.abs(across * half) < (half - 0.95) * eye) return null
        return band(p.beams, 0.68 - u * 0.34 + (Math.abs(across) > 0.68 ? 0.28 : 0), bayer(x, y))
    })
    traceWalls(sprite, walls, (u, side) => {
        const behind = side < 0 === u < CROSSING
        return behind && eye > 0 && u < 0.78 ? p.beamMiddle : u < 0.4 || eye > 0 && u < 0.72 ? p.core : p.beam
    })
    paintBall(sprite, p, 1.6, 0.25)
}

const wobbleSpeed: Draw = ({ sprite, p, t: speed, phase }) => {
    const center = BIG / 2
    const walls: Walls = (u) => [0, bell(u, 2.7)]
    const paintPose = (tilt: number, waist: number, wall: number, fill: number): void => {
        const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)]
        const put = (wide: number, high: number, color: number): void => putInner(sprite, center + wide * cos - high * sin, center + wide * sin + high * cos, color)
        paintHourglass(sprite, walls, () => fill, tilt)
        for (const sign of [-1, 1]) {
            for (let step = -12; step <= 12; step++) put(step / 12 * bell(1, 2.7), sign * HOURGLASS * lipAt(step / 12), wall)
            for (let step = 0; step <= 48; step++) for (const side of [-1, 1]) {
                const u = step / 48
                put(side * bell(u, 2.7), sign * u * HOURGLASS, u < 0.38 ? waist : wall)
            }
        }
    }

    // Outer lines stop two rows short of the bend, or they would touch it
    for (const [line, reach] of [4.9, 2.9, 1.9].slice(0, speed).entries()) for (const side of [-1, 1]) for (let step = -20; step <= 20; step++) {
        const high = step / 20 * reach
        putInner(sprite, center + side * (5.3 + line * 2 + high * high * 0.045), center + high, line === 0 ? p.beam : p.beamMiddle)
    }
    // Widest at phase 0, the only frame reduced motion shows
    const tiltAt = (turn: number): number => speed > 0 ? Math.cos(turn * TAU) * 17 * RADIAN : 0
    if (speed > 1) paintPose(tiltAt(phase - 0.17), p.fieldDeep, p.fieldDeep, p.fieldDeep)
    paintPose(tiltAt(phase), p.spark, p.field, p.fieldMiddle)
    paintBall(sprite, p, 1.85, 0.25)
}

type Step = (look: StarKnobLook) => number
const whole = (min: number, max: number): Step => ({ value }) => clamp(Math.round(value), min, max)
const sixteenths = (from: number): Step => ({ at }) => Math.round(clamp((at - from) / (1 - from), 0, 1) * 16) / 16

interface Knob {
    readonly draw: Draw
    /* All that a drawing learns about the slider, and so its key in starKnobPicture */
    readonly step?: Step
    /* 21 where one row or column has to run through the middle */
    readonly size?: number
    readonly strip?: boolean
}
const KNOBS: Readonly<Record<string, Knob>> = {
    spin: { draw: spin, step: sixteenths(0.42), strip: true },
    lean: { draw: lean, step: whole(0, 90), size: 21 },
    radius: { draw: radius },
    pulse: { draw: pulse, step: sixteenths(0), size: 21, strip: true },
    shutter: { draw: shutter, step: whole(0, 24) },
    field: { draw: field },
    magnetosphere: { draw: magnetosphere },
    spread: { draw: spread },
    twist: { draw: twist },
    arcs: { draw: arcs },
    sweeps: { draw: sweeps, step: whole(0, 3) },
    'sweep-width': { draw: sweepWidth },
    'sweep-light': { draw: sweepLight },
    'beam-width': { draw: beamWidth, step: whole(4, 40) },
    'beam-length': { draw: beamLength },
    grain: { draw: grain },
    glow: { draw: glow },
    wobble: { draw: wobble },
    'wobble-speed': { draw: wobbleSpeed, step: ({ value }) => clamp(Math.ceil(value), 0, 3), strip: true },
}
const stepOf = ({ step }: Knob, look: StarKnobLook): number => step ? step(look) : smoothAt(look.at)

const painterOf = (knob: Knob): StarPainter => (look) => {
    const { draw, size = BIG, strip } = knob
    const [p, t] = [pulsarPalette(look.colors), stepOf(knob, look)]
    const paintFrame = (phase: number): Sprite => {
        const sprite = createSprite(size)
        draw({ sprite, p, t, phase })
        return outline(sprite, INK)
    }
    return strip ? buildStrip(size, paintFrame) : paintFrame(0)
}

export const STAR_KNOBS: Readonly<Record<string, StarPainter>> = Object.fromEntries(Object.entries(KNOBS).map(([name, knob]) => [name, painterOf(knob)]))
export const STRIPS: ReadonlySet<string> = new Set(Object.keys(KNOBS).filter((name) => KNOBS[name].strip))

/* Loops per STRIP_TIME in slider.ts */
export const stripRate = (name: string, value: number): number => {
    if (name === 'spin') return 0.36 * 255 ** (value / 1000)
    if (name === 'pulse') return value > 0 ? 2.6 : 0
    return value * 1.4
}

export const starKnobPicture = (name: string, look: StarKnobLook): string => `${stepOf(KNOBS[name], look)}|${look.colors.join()}`
