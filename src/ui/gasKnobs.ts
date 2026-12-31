import { clamp } from './color'
import { BIG, band, createKnobSet, paintCells, whole, type Draw as KnobDraw, type StarKnobLook } from './knobSet'
import { bayer, fbm, isEvenCell, type Sprite } from './pixelArt'

const RADIAN = Math.PI / 180
const [LIGHT_X, LIGHT_Y, LIGHT_Z] = [-0.5, -0.45, 0.74]

const gasPalette = (colors: readonly number[]) => {
    const [c0, c1, c2, c3, c4, c5, stormLight, stormDark] = colors
    return { c0, c1, c2, c4, c5, stormLight, stormDark, ramp: [c5, c4, c3, c2, c1, c0] }
}
type Palette = ReturnType<typeof gasPalette>
type Draw = KnobDraw<Palette>

interface DiscPoint {
    readonly x: number
    readonly y: number
    readonly nx: number
    readonly ny: number
    readonly nz: number
    readonly r: number
    /* 0 at night to 0.96 */
    readonly sun: number
}

const SMALL_DISC = 8.35
const radiusOf = (sprite: Sprite): number => sprite.width === BIG ? 8.65 : SMALL_DISC

const paintGiant = (sprite: Sprite, shade: (point: DiscPoint) => number | null): void => {
    const radius = radiusOf(sprite)
    paintCells(sprite, ({ x, y, dx, dy }) => {
        const [nx, ny] = [dx / radius, dy / radius]
        const r2 = nx * nx + ny * ny
        if (r2 > 1) return null
        const nz = Math.sqrt(1 - r2)
        const sun = clamp((nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z) * 0.62 + 0.34, 0, 0.96)
        return shade({ x, y, nx, ny, nz, r: Math.sqrt(r2), sun })
    })
}

const shadeSurface = (p: Palette, x: number, y: number, sun: number, tone: number, amp = 0.28, dither = bayer(x, y)): number =>
    band(p.ramp, sun + tone * amp * (0.45 + 0.55 * sun), dither)

const softBands = (nx: number, ny: number): number => {
    const wave = (fbm(nx * 2.1 + 3.4, ny * 2.8 + 1.9, 2, 11) - 0.5) * 0.16
    return Math.cos((ny + wave) * Math.PI * 3.1 + 0.35)
}

const equatorColor = (p: Palette, x: number, sun: number): number =>
    sun > 0.3 ? (x & 1) === 0 ? p.c0 : p.c4 : (x & 1) === 0 ? p.c2 : p.c5

/* Bands & Clouds */

const banding: Draw = ({ sprite, p, t }) => {
    const chaos = 1 - t
    paintGiant(sprite, ({ x, y, nx, ny, sun }) => {
        const wx = (fbm(nx * 2.1 + 1.4, ny * 2.1 + 5.2, 2, 13) - 0.5) * 1.4
        const wy = (fbm(nx * 2.1 + 6.7, ny * 2.1 + 2.3, 2, 29) - 0.5) * 1.4
        const clouds = (fbm((nx + wx * 0.55) * 2.4 + 3.1, (ny + wy * 0.55) * 2.4 + 1.8, 3, 41) - 0.5) * 2.5
        const wave = Math.cos((ny + wy * chaos * 0.52) * Math.PI * 3.3 + 0.2)
        const tidy = Math.sign(wave) * Math.abs(wave) ** (1 - t * 0.45)
        const tone = clamp(clouds * chaos ** 0.85 + tidy * t ** 0.85, -1, 1)
        return shadeSurface(p, x, y, sun, tone, 0.32)
    })
}

const bands: Draw = ({ sprite, p, t: count }) => {
    const radius = radiusOf(sprite)
    const center = sprite.height / 2
    const rawOf = (row: number): number =>
        Math.floor((Math.asin(clamp((row + 0.5 - center) / radius, -1, 1)) / Math.PI + 0.5) * count)
    // Advance at most one band per row from the equator outward, so high counts stay alternating pinstripes
    const index = new Int32Array(sprite.height)
    index[10] = rawOf(10)
    index[11] = rawOf(11)
    for (let row = 12; row < sprite.height - 1; row++) index[row] = index[row - 1] + (rawOf(row) > rawOf(row - 1) ? 1 : 0)
    for (let row = 9; row >= 1; row--) index[row] = index[row + 1] - (rawOf(row) < rawOf(row + 1) ? 1 : 0)

    paintGiant(sprite, ({ x, y, sun }) => {
        const tone = (index[y] & 1) === 0 ? 1 : -1
        const dither = count >= 14 ? 0.5 + (bayer(x, y) - 0.5) * 0.3 : bayer(x, y)
        return shadeSurface(p, x, y, sun, tone, 0.35, dither)
    })
}

const CURL_WAVES = [
    [],
    [0b01100],
    [0b01100, 0b00110],
    [0b11000, 0b01100, 0b00110],
    [0b11000, 0b01101, 0b00110],
    [0b11000, 0b01000, 0b01101, 0b00110],
] as const

const curl: Draw = ({ sprite, p, t: stage }) => {
    const wave = CURL_WAVES[stage]
    paintGiant(sprite, ({ x, y, sun }) => {
        let inside = y >= 9 && y <= 12
        if (!inside && wave.length > 0 && x >= 3 && x <= 17) {
            const h = y < 9 ? 9 - y : y - 12
            const mask = wave[h - 1]
            if (mask !== undefined && (mask >> (4 - (x - 3) % 5) & 1) === 1) inside = true
        }
        const dither = 0.5 + (bayer(x, y) - 0.5) * 0.35
        return shadeSurface(p, x, y, sun, inside ? 1 : -1, 0.34, dither)
    })
}

// A light hook (L) that rises from the band and curls over a middle tone; half a turn keeps the direction
const EDDY = ['.LL.', 'LmmL', 'LmL.', 'LLmm'] as const
// [left, top, turned]
const EDDIES = [[9, 5, false], [4, 13, true], [14, 5, false], [9, 13, true], [4, 5, false], [14, 13, true]] as const

const swirls: Draw = ({ sprite, p, t: count }) => {
    paintGiant(sprite, ({ x, y, sun }) => {
        for (const [left, top, turned] of EDDIES.slice(0, count)) {
            const [column, row] = turned ? [left + 3 - x, top + 3 - y] : [x - left, y - top]
            const mark = EDDY[row]?.[column]
            if (mark === 'L') return sun > 0.25 ? p.c0 : p.c1
            if (mark === 'm') return band(p.ramp, 0.12 + sun * 0.42, 0.5)
        }
        return band(p.ramp, 0.22 + sun * 0.56 + (y >= 8 && y <= 13 ? 0.16 : -0.18), bayer(x, y))
    })
}

const swirlSize: Draw = ({ sprite, p, t }) => {
    const reach = 0.24 + t * 0.66
    const turns = 3.8 + t * 5.8
    paintGiant(sprite, ({ x, y, nx, ny, r, sun }) => {
        const bg = Math.cos(ny * Math.PI * 3.2 + 0.3) * 0.52
        if (r >= reach) return shadeSurface(p, x, y, sun, bg, 0.26)
        const u = r / reach
        const spiral = Math.sin(Math.atan2(ny, nx) * 2 - u * turns)
        const sharp = Math.sign(spiral) * Math.abs(spiral) ** 0.6
        const blend = clamp((1 - u) * 5, 0, 1)
        return shadeSurface(p, x, y, sun, bg * (1 - blend) + sharp * blend, 0.32)
    })
}

// Centered on alternating rows of the 22×22 disc so thin threads stay solid
const PUFFS = [
    [-0.3, -0.52], [0.32, -0.29], [-0.38, -0.06],
    [0.26, 0.17], [-0.28, 0.4], [0.24, 0.64],
] as const

const streaks: Draw = ({ sprite, p, t }) => {
    const rx = 0.21 * (1 + t * 4.4)
    const ry = 0.21 / (1 + t * 1.9)
    const fx = 3.2 / (1 + t * 3.6)
    const fy = 3.2 * (1 + t * 1.3)
    paintGiant(sprite, ({ x, y, nx, ny, sun }) => {
        let puff = 0
        for (const [px, py] of PUFFS) {
            const d = Math.hypot((nx - px) / rx, (ny - py) / ry)
            if (d < 1) puff = Math.max(puff, 1 - d * d)
        }
        const grain = (fbm(nx * fx + 2.3, ny * fy + 4.7, 2, 53) - 0.5) * 0.45
        const tone = puff > 0 ? 0.35 + puff * 0.75 : -0.45 + grain
        return shadeSurface(p, x, y, sun, tone, 0.32)
    })
}

const contrast: Draw = ({ sprite, p, t }) => {
    paintGiant(sprite, ({ x, y, ny, sun }) => {
        const wave = Math.cos(ny * Math.PI * 2.8 + 0.3)
        const sharp = Math.sign(wave) * Math.abs(wave) ** (1.2 - t * 0.85)
        const lit = 0.56 + (sun - 0.56) * (0.16 + t * 0.84)
        const level = lit + sharp * (0.03 + t * 0.46) * (0.45 + 0.55 * sun)
        const dither = 0.5 + (bayer(x, y) - 0.5) * (1 - t * 0.7)
        return band(p.ramp, level, dither)
    })
}

const haze: Draw = ({ sprite, p, t }) => {
    paintGiant(sprite, ({ x, y, nx, ny, r, sun }) => {
        const wave = softBands(nx, ny)
        const veil = t === 0 ? 0 : Math.min(0.66 + r * 0.48, clamp((r - (1 - t * 1.08)) / 0.48 + t * 0.18, 0, 1))
        const ghost = Math.max(0, -wave) * 0.3 * (1 - r * r)
        const level = (sun + wave * 0.32 * (0.45 + 0.55 * sun)) * (1 - veil) + (0.74 + t * 0.08 + sun * 0.22) * veil
        return band(p.ramp, Math.min(level, 1) - ghost * veil, bayer(x, y))
    })
}

/* Storms & Poles */

/* A cell's place in a storm: 1 is the oval's edge, and null is out of sight */
type PlaceAt = (x: number, y: number) => readonly [number, number] | null
const isIn = (place: ReturnType<PlaceAt>): boolean => place !== null && Math.hypot(...place) <= 1
const touches = (x: number, y: number, test: (x: number, y: number) => boolean): boolean => test(x - 1, y) || test(x + 1, y) || test(x, y - 1) || test(x, y + 1)

/* null outside the storm and its collar */
const stormColor = (p: Palette, x: number, y: number, sun: number, placeAt: PlaceAt): number | null => {
    const place = placeAt(x, y)
    // The collar parts a pale storm from pale clouds
    if (!place || !isIn(place)) return touches(x, y, (nearX, nearY) => isIn(placeAt(nearX, nearY))) ? sun > 0.3 ? p.c4 : p.c5 : null
    // Low and to one side, because a middle one looks back
    return Math.hypot((place[0] + 0.2) / 0.72, (place[1] - 0.55) / 0.4) <= 1 ? p.stormDark : p.stormLight
}

const storm: Draw = ({ sprite, p, t }) => {
    const [radius, center] = [radiusOf(sprite), sprite.width / 2]
    const [rx, ry] = t > 0 ? [(1.1 + t * 3.18) / radius, (0.52 + t * 2.02) / radius] : [0.34, 0.22]
    const placeAt: PlaceAt = (x, y) => {
        const [u, v] = [(x + 0.5 - center) / radius / rx, (y + 0.5 - center) / radius / ry]
        // The power keeps every size round-ended on the grid
        return [u, t > 0 ? Math.sign(v) * Math.abs(v) ** 0.72 : v]
    }
    const isOut = (x: number, y: number): boolean => !isIn(placeAt(x, y))
    paintGiant(sprite, ({ x, y, nx, ny, sun }) => {
        if (t === 0) return !isOut(x, y) && touches(x, y, isOut) && isEvenCell(x, y) ? p.stormDark : shadeSurface(p, x, y, sun, softBands(nx, ny), 0.2)
        const s = Math.hypot(nx / rx, ny / ry)
        const part = s < 1.65 ? (1 - clamp((s - 1.15) * 2, 0, 1)) * 0.16 * Math.sign(ny) : 0
        return stormColor(p, x, y, sun, placeAt) ?? shadeSurface(p, x, y, sun, softBands(nx, ny + part), 0.2)
    })
}

/* side is 1 for the near half of the planet, and −1 for the far one */
const placeOn = (sprite: Sprite, lat: number, lon: number, rx: number, ry: number, side = 1): PlaceAt => {
    const [radius, center] = [radiusOf(sprite), sprite.width / 2]
    const [sinLat, cosLat, sinLon, cosLon] = [Math.sin(lat), Math.cos(lat), Math.sin(lon), Math.cos(lon)]
    return (x, y) => {
        const [nx, ny] = [(x + 0.5 - center) / radius, (y + 0.5 - center) / radius]
        const r2 = nx * nx + ny * ny
        if (r2 > 1) return null
        const nz = Math.sqrt(1 - r2) * side
        const depth = nx * sinLon + nz * cosLon
        return depth * cosLat - ny * sinLat <= 0 ? null : [(nx * cosLon - nz * sinLon) / rx, (ny * cosLat + depth * sinLat) / ry]
    }
}
const paintPlaced = (sprite: Sprite, p: Palette, placeAt: PlaceAt, behind: (x: number, y: number) => number | null = () => null): void => {
    paintGiant(sprite, ({ x, y, nx, ny, sun }) => stormColor(p, x, y, sun, placeAt) ?? behind(x, y)
        ?? (y === sprite.height >> 1 ? equatorColor(p, x, sun) : shadeSurface(p, x, y, sun, softBands(nx, ny), 0.16)))
}

const stormLat: Draw = ({ sprite, p, t: rows }) => {
    paintPlaced(sprite, p, placeOn(sprite, Math.asin(rows / SMALL_DISC), 0, 0.31, 0.165))
}

const stormLon: Draw = ({ sprite, p, t: degrees }) => {
    const farAt = placeOn(sprite, 0, degrees * RADIAN, 0.42, 0.26, -1)
    const isOut = (x: number, y: number): boolean => !isIn(farAt(x, y))
    paintPlaced(sprite, p, placeOn(sprite, 0, degrees * RADIAN, 0.31, 0.165), (x, y) =>
        isOut(x, y) || !touches(x, y, isOut) ? null : isEvenCell(x, y) ? p.stormLight : p.stormDark)
}

// [middle, top] of each oval, from the middle of the disc outward
const OVALS = [[10, 11], [6, 12], [14, 12], [2, 11], [18, 11]] as const

// Steps down from the brightest color
const OVAL = [[1, 0, 1], [1, 1, 2]] as const

const ovals: Draw = ({ sprite, p, t: count }) => {
    paintGiant(sprite, ({ x, y, nx, ny, sun }) => {
        for (const [middle, top] of OVALS.slice(0, count)) {
            const [column, row] = [x - middle + 1, y - top]
            if (column < 0 || column > 2 || row < 0 || row > 2) continue
            if (row === 2) {
                if (column > 0) return p.c5
                continue
            }
            const step = OVAL[row][column] + (sun < 0.25 ? 1 : 0)
            return step === 0 ? p.c0 : step === 1 ? p.c1 : p.c2
        }
        if (y >= 10 && y <= 14) return band(p.ramp, 0.08 + sun * 0.36, bayer(x, y))
        return shadeSurface(p, x, y, sun, softBands(nx, ny), 0.22)
    })
}

const pole: Draw = ({ sprite, p, t }) => {
    const [sinTip, cosTip] = [Math.sin(50 * RADIAN), Math.cos(50 * RADIAN)]
    const cap = t > 0 ? 0.14 + t * 0.66 : -1
    paintGiant(sprite, ({ x, y, ny, nz, sun }) => {
        const toPole = clamp(nz * sinTip - ny * cosTip, -1, 1)
        const away = toPole > 0 ? Math.sqrt(1 - toPole * toPole) : 2
        if (away < cap) return band(p.ramp, sun * 0.32 - (1 - away / cap) * 0.16, bayer(x, y))
        return shadeSurface(p, x, y, sun, Math.cos(Math.acos(toPole) * 5.5) + (away < cap + 0.11 ? 0.25 : 0), 0.28)
    })
}

// A new stage from just past each fifth, so any value above 0 shows
const fifths = ({ at }: StarKnobLook): number => Math.ceil(at * 5 - 1e-9)

// Whole rows, because an oval this small turns into a box between two
const rowsUp = ({ value }: StarKnobLook): number => Math.round(Math.sin(clamp(value, -60, 60) * RADIAN) * SMALL_DISC)

export const { STAR_KNOBS, STRIPS, stripRate, starKnobPicture } = createKnobSet(gasPalette, {
    banding: { draw: banding },
    bands: { draw: bands, step: whole(2, 24) },
    curl: { draw: curl, step: fifths },
    swirls: { draw: swirls, step: ({ at }) => Math.round(at * 6) },
    'swirl-size': { draw: swirlSize },
    streaks: { draw: streaks },
    contrast: { draw: contrast },
    haze: { draw: haze },
    storm: { draw: storm, size: 21 },
    'storm-lat': { draw: stormLat, step: rowsUp, size: 21 },
    'storm-lon': { draw: stormLon, step: whole(-180, 180), size: 21 },
    ovals: { draw: ovals, step: fifths, size: 21 },
    pole: { draw: pole, size: 21 },
})
