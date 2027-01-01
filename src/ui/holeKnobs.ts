import { clamp, fromHsv, mix, toHsv, unpack } from './color'
import { band, createKnobSet, paintCells, whole, type Draw as KnobDraw } from './knobSet'
import { bayer, type Sprite } from './pixelArt'

const [BLACK, SHADOW_RIM, SHADOW_R] = [0x000000, 0x454e6b, 4.76]
const [DEFAULT_BAND_RX, DEFAULT_ARCH, DEFAULT_ARC] = [9.9, 2.95, 1.9]
const [DEFAULT_BRIGHTNESS, DEFAULT_BEAMING] = [0.58, 0.32]

const luma = (color: number): number => {
    const [r, g, b] = unpack(color)
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

const atLuma = (color: number, target: number): number => {
    const { h, s } = toHsv(color)
    const base = fromHsv({ h, s, v: 1 })
    const baseL = Math.max(0.08, luma(base))
    return baseL >= target ? fromHsv({ h, s, v: clamp(target / baseL, 0, 1) }) : mix(base, 0xffffff, clamp((target - baseL) / (1 - baseL), 0, 1))
}

const holePalette = (colors: readonly number[]) => {
    const [d0, d1, d2, d3, d4, d5, ring, j0, j1, j2] = colors
    const cut = clamp(0.42 + luma(d0) * 0.36, 0.42, 0.76)
    const [ember, dim, blaze] = [mix(d0, BLACK, cut), mix(d0, BLACK, cut * 0.5), mix(d5, 0xffffff, 0.68)]
    const mute = clamp(0.32 + luma(d3) * 0.34, 0.32, 0.64)
    const muted = [d0, d1, d2, d3].map((stop) => mix(stop, BLACK, mute))
    const [ringDim, ringBright, ringHot] = [mix(ring, BLACK, 0.36), mix(ring, 0xffffff, 0.55), mix(ring, 0xffffff, 0.85)]
    // Matched-luminance ramps keep Color Shift equally bright on both halves
    const shiftRamps = [d0, d1, d2, d3, d4, d5].map((stop) => [0.28, 0.48, 0.68, 0.86].map((target) => atLuma(stop, target)))
    return {
        full: [ember, dim, d0, d1, d2, d3, d4, d5, blaze] as const,
        glow: [ember, dim, d0, d1, d2, d3] as const,
        muted, shiftRamps,
        ringSoft: [muted[2], ringDim, ring] as const,
        ringRamp: [SHADOW_RIM, ringDim, ring, ringBright] as const,
        ringHoop: [ringDim, ring, ringBright, ringHot] as const,
        jet: [j0, j1, j2, mix(j2, 0xffffff, 0.62)] as const,
    }
}
type Palette = ReturnType<typeof holePalette>
type Draw = KnobDraw<Palette>

interface HoleOptions {
    readonly scale?: number
    readonly bandRx?: number
    readonly bandThick?: number
    readonly archThick?: number
    readonly arcThick?: number
    readonly inner?: number
    readonly brightness?: number
    readonly glow?: number
    readonly halo?: number
    readonly shift?: number
    readonly beaming?: number
    readonly ring?: number
    readonly dimDisk?: boolean
    readonly jets?: number
}

const touches = (x: number, y: number, test: (x: number, y: number) => boolean): boolean =>
    test(x - 1, y) || test(x + 1, y) || test(x, y - 1) || test(x, y + 1)

const paintJets = (sprite: Sprite, p: Palette, t: number): void => {
    if (t <= 0) return
    const [c, startY, tip] = [sprite.width / 2, 3.0, 4.7 + t * 5.0]
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const [ay, ax] = [Math.abs(dy), Math.abs(dx)]
        if (ay < startY || ay > tip) return null
        const s = clamp((ay - startY) / Math.max(1, tip - startY), 0, 1)
        const half = 0.85 + s * (0.45 + t * 1.45)
        if (ax > half) return null
        const [fromTip, across, dither] = [tip - ay, ax / Math.max(0.5, half), bayer(x, y)]
        if (fromTip < 2 && dither > clamp(fromTip / 2, 0, 1) * (1 - across * 0.42) + (ax < 1 ? 0.38 : 0.2)) return null
        const knotA = tip >= 6.4 ? Math.max(0, 1 - Math.hypot(dx * 0.9, ay - 5.5) / 1.35) : 0
        const knotB = tip >= 8.4 ? Math.max(0, 1 - Math.hypot(dx * 0.7, ay - 7.5) / 1.45) : 0
        return band(p.jet, clamp(0.84 - across * 0.65 - s * 0.28 + Math.max(knotA, knotB) * 0.52, 0, 1), dither)
    }, c, c)
}

const paintHole = (sprite: Sprite, p: Palette, options: HoleOptions = {}): void => {
    const {
        scale = 1, bandRx = DEFAULT_BAND_RX, bandThick = 1, archThick = DEFAULT_ARCH, arcThick = DEFAULT_ARC,
        inner = 0, brightness = DEFAULT_BRIGHTNESS, glow = 0, halo = 0, shift,
        beaming = DEFAULT_BEAMING, ring = 0.32, dimDisk = false, jets = 0,
    } = options
    const [c, shadowR, rx] = [sprite.width / 2, SHADOW_R * scale, bandRx * scale]
    const gap = inner > 0 ? (0.95 + inner * 2.15) * scale : 0
    const [archIn, archW] = [shadowR + gap, Math.max(1.05, (archThick - inner * 1.6) * scale)]
    const [arcIn, arcW] = [shadowR + gap * 0.9, Math.max(0.95, (arcThick - inner * 0.75) * scale)]
    const holeRx = inner > 0 ? shadowR + gap * 0.88 : 0
    const [holeRy, glowW, haloW] = [holeRx * 0.3, glow * 1.6 * scale, halo * 5.2 * scale]
    const isShadow = (x: number, y: number): boolean => Math.hypot(x + 0.5 - c, y + 0.5 - c) <= shadowR

    const shadeDisk = (heat: number, side: number, dither: number, lift = 0): number => {
        if (shift !== undefined) {
            const hueAt = clamp(0.5 + side * (shift * 0.7 + shift * shift * 0.65), 0, 1) * (p.shiftRamps.length - 1)
            const hue = Math.min(p.shiftRamps.length - 1, Math.floor(hueAt) + (hueAt - Math.floor(hueAt) > dither ? 1 : 0))
            return band(p.shiftRamps[hue], clamp(0.08 + heat * 0.84 + lift, 0, 1), dither)
        }
        if (dimDisk) return band(p.muted, 0.18 + heat * 0.64 + side * 0.16, dither)
        const base = 0.22 + (brightness - DEFAULT_BRIGHTNESS) * 0.66
        const level = base + heat * (0.34 + brightness * 0.34) + side * beaming * 0.58 + lift
        return band(p.full, level, dither)
    }

    paintCells(sprite, ({ x, y, dx, dy, dist }) => {
        const dither = bayer(x, y)
        const side = clamp(dx / Math.max(1, rx), -1, 1)
        const ux = Math.abs(dx) / Math.max(1, rx)
        const bow = ux < 1 ? Math.sqrt(1 - ux * ux) : 0
        const bandY = (0.35 + (1.15 + inner * 1.15) * bow) * scale
        const bandHalf = Math.max(0.55, (0.46 + (0.98 - inner * 0.42) * bow ** 0.85 * bandThick) * scale)
        const bandDist = Math.abs(dy - bandY)

        const inCutout = holeRx > 0 && Math.hypot(dx / holeRx, (dy - 0.35 * scale) / holeRy) < 1
        if (ux < 1 && bandDist <= bandHalf && !inCutout) {
            const coreX = clamp(1 - Math.abs(dx) / Math.max(1, rx), 0, 1)
            const coreY = clamp(1 - bandDist / Math.max(0.5, bandHalf), 0, 1)
            const heat = clamp(coreX ** 0.85 * 0.82 + coreY * 0.28, 0, 1)
            return shadeDisk(heat, side, dither, 0.08)
        }

        if (isShadow(x, y)) return BLACK

        const onBorder = touches(x, y, isShadow)
        const cosT = dist > 0 ? dx / dist : 1

        if (ring > 0) {
            if (dimDisk) {
                const hoopW = ring <= 0.4 ? 0 : (ring - 0.4) / 0.6 * 2.35 * scale
                if (onBorder) {
                    if (ring < 0.3) return band(p.ringSoft, 0.52 + cosT * 0.22, dither)
                    return band(p.ringHoop, ring < 0.5 ? 0.52 + cosT * 0.18 : 0.72 + ring * 0.28, dither)
                }
                if (hoopW > 0 && dist <= shadowR + 0.65 + hoopW) {
                    const rf = 1 - clamp((dist - shadowR) / (0.65 + hoopW), 0, 1)
                    return band(p.ringHoop, 0.28 + rf * (0.45 + ring * 0.42) + cosT * 0.1, dither)
                }
            } else if (onBorder) {
                return band(p.ringRamp, clamp(0.28 + brightness * 0.58 + cosT * beaming * 0.44, 0.08, 1), dither)
            }
        }

        const cos2 = cosT * cosT
        const wingFlare = dy < bandY ? cos2 * cos2 * Math.max(0, Math.min(1.4 * scale, (rx - archIn - archW) * 0.42)) * (1 - inner * 0.75) : 0
        const archOut = archIn + archW + wingFlare
        if (dy < bandY && dist >= archIn && dist <= archOut) {
            const frac = clamp((dist - archIn) / Math.max(0.5, archOut - archIn), 0, 1)
            return shadeDisk((1 - frac) ** 0.85, side, dither)
        }

        const arcOut = arcIn + arcW
        if (dy >= bandY && dist >= arcIn && dist <= arcOut) {
            const frac = clamp((dist - arcIn) / Math.max(0.5, arcW), 0, 1)
            return shadeDisk((1 - frac) ** 0.85 * 0.88, side, dither, -0.05)
        }

        if (glow > 0) {
            const overArch = dy < bandY ? dist - archOut : dist - arcOut
            const overBand = ux < 1.18 ? Math.max(bandDist - bandHalf, (ux - 1) * rx) : Infinity
            const over = Math.min(overArch > 0 ? overArch : Infinity, overBand > 0 ? overBand : Infinity)
            if (over <= glowW) {
                const fall = 1 - over / glowW
                const sideBias = beaming > 0.6 ? Math.max(0, cosT) : 1
                if (dither < fall * (0.48 + glow * 0.52) * sideBias) {
                    return band(p.glow, fall * (0.55 + glow * 0.45) + cosT * beaming * 0.2, dither)
                }
            }
        }
        if (halo > 0) {
            const overArc = dy < bandY ? dist - archOut : dist - arcOut
            const overBand = Math.hypot(Math.max(0, Math.abs(dx) - rx), Math.max(0, bandDist - bandHalf))
            const over = Math.min(overArc > 0 ? overArc : Infinity, overBand)
            if (over <= haloW) {
                const fall = 1 - over / haloW
                if (dither < fall ** 1.35 * (0.38 + halo * 0.52)) {
                    return band(p.glow, fall * (0.35 + halo * 0.55) + cosT * beaming * 0.18, dither)
                }
            }
        }
        return onBorder ? SHADOW_RIM : null
    }, c, c)

    paintJets(sprite, p, jets)
}

const paintArms = (sprite: Sprite, p: Palette, count: number): void => {
    const c = sprite.width / 2
    const shadowR = 3.1
    const twist = count === 1 ? 5.2 : 3.4 / Math.sqrt(count)
    const isShadow = (x: number, y: number): boolean => Math.hypot(x + 0.5 - c, y + 0.5 - c) <= shadowR
    paintCells(sprite, ({ x, y, dx, dy, dist }) => {
        if (isShadow(x, y)) return BLACK
        const dither = count >= 5 ? 0.5 + (bayer(x, y) - 0.5) * 0.45 : bayer(x, y)
        if (touches(x, y, isShadow)) return band(p.ringRamp, 0.72 + (dx / dist) * 0.18, dither)
        const frac = clamp((dist - shadowR) / (9.7 - shadowR), 0, 1)
        const wave = 0.5 + 0.5 * Math.cos((Math.atan2(dy, dx) - frac * twist) * count)
        if (dist > 9.7 - (1 - wave) * (count === 1 ? 2.1 : 1.35)) return null
        const arm = wave ** (count >= 4 ? 1.45 : 1.15)
        return band(p.full, 0.08 + arm * (0.44 + (1 - frac) * 0.44), dither)
    }, c, c)
}

const paintJetWidth = (sprite: Sprite, p: Palette, t: number): void => {
    const c = sprite.width / 2
    const [startY, tip] = [2.6, 9.2]
    paintCells(sprite, ({ dx, dy }) => {
        const [ay, ax] = [Math.abs(dy), Math.abs(dx)]
        if (ay < startY || ay > tip) return null
        const s = clamp((ay - startY) / (tip - startY), 0, 1)
        const half = 0.35 + t * 1.4 + s * t * 1.6
        if (ax > half) return null
        const across = ax / Math.max(0.4, half)
        if (tip - ay < 1 && t > 0.3 && across > 0.75) return null
        return band(p.jet, clamp(0.95 - across * 0.72 - s * 0.22, 0, 1), 0.5)
    }, c, c)
}

const paintKnots = (sprite: Sprite, p: Palette, t: number): void => {
    const c = sprite.width / 2
    const outerRx = t < 0.15 ? 0 : t < 0.35 ? 1.1 : t < 0.75 ? 1.7 : 2.25
    const innerRx = t < 0.15 ? 0 : t < 0.35 ? 1.1 : t < 0.95 ? 1.7 : 2.25
    const ry = t < 0.15 ? 0 : t < 0.35 ? 0.6 : 1.3
    const beads = [[8, outerRx], [4, innerRx]] as const
    paintCells(sprite, ({ dx, dy }) => {
        const [ay, ax] = [Math.abs(dy), Math.abs(dx)]
        if (ay < 3 || ay > 9) return null
        if (t < 0.15) return ax <= 1 ? p.jet[1] : null
        for (const [by, rx] of beads) {
            const cy = dy < 0 ? -by : by
            const dist = Math.hypot(ax / rx, (dy - cy) / ry)
            if (dist <= 1) {
                const core = t < 0.35 ? -1 : t < 0.55 ? 0 : 0.8
                return dist <= core ? p.jet[3] : p.jet[2]
            }
        }
        if (t >= 0.55) return ay === 6 && ax === 0 ? p.jet[0] : null
        const shaftHalf = t < 0.35 ? 1 : ay === 6 ? 0 : 1
        return ax <= shaftHalf ? p.jet[1] : null
    }, c, c)
}

const paintJetSpeed = (sprite: Sprite, p: Palette, t: number): void => {
    const c = sprite.width / 2
    const tip = Math.min(9.2, 5.1 + t * 5.0)
    const maxAy = Math.floor(tip)
    const streakStart = t >= 0.95 ? 4 : 5
    const streakEnd = t < 0.4 ? 0 : Math.min(9, Math.round(4 + t * 5))
    paintCells(sprite, ({ dx, dy }) => {
        const [ay, ax] = [Math.abs(dy), Math.abs(dx)]
        if (ay < 3 || ay > 9) return null
        if (ax === 2 && ay >= streakStart && ay <= streakEnd) {
            const lead = (ay - streakStart) / Math.max(1, streakEnd - streakStart)
            return lead > 0.55 ? p.jet[3] : lead > 0.2 ? p.jet[2] : p.jet[1]
        }
        if (ay > maxAy) return null
        const s = (ay - 3) / Math.max(1, maxAy - 3)
        let half = 0
        if (t < 0.15) half = ay < maxAy ? 2 : 1
        else if (t < 0.35) half = ay < maxAy ? 1 : 0
        else half = ay === 3 ? 1 : 0
        if (ax > half) return null
        if (ax === 0) return t < 0.15 ? (s > 0.7 ? p.jet[1] : p.jet[2]) : s > 0.65 || t >= 0.6 ? p.jet[3] : p.jet[2]
        return t < 0.15 ? (ax === 2 ? p.jet[0] : p.jet[1]) : p.jet[1]
    }, c, c)
}

const TEMP_RAMPS = [
    [0x42060a, 0x8a1214, 0xd6281c],
    [0x7a1610, 0xd44816, 0xff8c24],
    [0xb04814, 0xf09c22, 0xffe858],
    [0xa88a68, 0xe6d4b8, 0xffffff],
    [0x2856b8, 0x5c9ef5, 0xdcf2ff],
] as const

const tempPalette = (p: Palette, t: number): Palette => {
    const pos = clamp(t, 0, 1) * (TEMP_RAMPS.length - 1)
    const i = Math.min(TEMP_RAMPS.length - 2, Math.floor(pos))
    const f = pos - i
    const [c0, c1, c2] = [0, 1, 2].map((k) => mix(TEMP_RAMPS[i][k], TEMP_RAMPS[i + 1][k], f))
    const ring = mix(c2, 0xffffff, 0.35)
    return {
        ...p,
        full: [mix(c0, BLACK, 0.35), c0, c0, mix(c0, c1, 0.45), c1, mix(c1, c2, 0.4), mix(c1, c2, 0.78), c2, c2] as const,
        ringRamp: [SHADOW_RIM, c1, ring, mix(ring, 0xffffff, 0.45)] as const,
    }
}

const withSmall = (paint: (sprite: Sprite, p: Palette, t: number) => void, scale = 0.63, bandRx = 11.1): Draw =>
    ({ sprite, p, t }) => {
        paintHole(sprite, p, { scale, bandRx })
        paint(sprite, p, t)
    }

export const { STAR_KNOBS, STRIPS, stripRate, starKnobPicture } = createKnobSet(holePalette, {
    size: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { scale: 0.5 + t * 0.5 }) },
    width: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { bandRx: 5.6 + t * 4.35, bandThick: 0.68 + t * 0.42, archThick: 1.05 + t * 2.95, arcThick: 0.95 + t * 1.35 }) },
    inner: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { inner: t }) },
    brightness: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { brightness: t, glow: clamp((t - 0.62) / 0.38, 0, 1), ring: 0.14 + t * 0.34 }) },
    beaming: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { beaming: t * 1.1, glow: clamp((t - 0.65) / 0.35, 0, 1) * 0.45 }) },
    ring: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { ring: t, dimDisk: true }) },
    jets: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { scale: 0.63, bandRx: 11.1, jets: t }) },
    glow: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { halo: t }) },
    shift: { draw: ({ sprite, p, t }) => paintHole(sprite, p, { shift: t, beaming: 0 }) },
    arms: { draw: ({ sprite, p, t }) => paintArms(sprite, p, t), step: whole(1, 6) },
    jetWidth: { draw: withSmall(paintJetWidth, 0.55, 12.6), size: 21 },
    knots: { draw: withSmall(paintKnots, 0.55, 12.6), size: 21 },
    jetSpeed: { draw: withSmall(paintJetSpeed, 0.55, 12.6), size: 21 },
    temperature: { draw: ({ sprite, p, t }) => paintHole(sprite, tempPalette(p, t), { beaming: 0.22 }) },
})
