import { braidStrands } from '../tsl/ring/spec'
import { clamp } from './color'
import { BIG, INK, TAU, band, createKnobSet, paintCells, putInner, whole, type Draw as KnobDraw, type StarKnobLook, type StarPainter } from './knobSet'
import { bayer, createSprite, fbm, setCell, type Sprite } from './pixelArt'

const RADIAN = Math.PI / 180
const CENTER = BIG / 2
// Fixed, so the planet stays apart from a ring of any color
const PLANET = [0x232a47, 0x3b4670, 0x5c6b9e, 0x8795c4] as const

const ringPalette = (colors: readonly number[]) => {
    const [bright, light, mid, shade, dark, deep] = colors
    return {
        bright, light, mid, shade, dark, deep,
        main: [shade, mid, light, bright], soft: [shade, mid, light], shadow: [deep, dark, shade],
        wide: [dark, shade, mid, light, bright], full: [deep, dark, shade, mid, light, bright],
    }
}
type Palette = ReturnType<typeof ringPalette>
type Draw = KnobDraw<Palette>

/* View A: Whole Ring */

const TILT = 20 * RADIAN
const OPEN = 0.6
const COS_OPEN = Math.sqrt(1 - OPEN * OPEN)
const PLANET_R = 3.2

const isPlanet = (x: number, y: number): boolean => Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER) <= PLANET_R
const touches = (x: number, y: number, test: (x: number, y: number) => boolean): boolean => test(x - 1, y) || test(x + 1, y) || test(x, y - 1) || test(x, y + 1)

/* Puts the planet between the two halves of a ring, with INK on the farther side wherever they meet */
const stackPlanet = (sprite: Sprite, front: Sprite): void => {
    const frontAt = (x: number, y: number): number => front.cells[y * BIG + x]
    paintCells(sprite, ({ x, y }) => sprite.cells[y * BIG + x] >= 0 && touches(x, y, isPlanet) ? INK : null)
    paintCells(sprite, ({ dx, dy, dist }) => {
        if (dist > PLANET_R) return null
        const [nx, ny] = [dx / PLANET_R, dy / PLANET_R]
        const lit = nx * -0.52 + ny * -0.58 + Math.sqrt(1 - nx * nx - ny * ny) * 0.63
        return PLANET[lit > 0.8 ? 3 : lit > 0.42 ? 2 : lit > 0.02 ? 1 : 0]
    })
    paintCells(sprite, ({ x, y }) => {
        if (frontAt(x, y) >= 0) return frontAt(x, y)
        return isPlanet(x, y) && touches(x, y, (nearX, nearY) => frontAt(nearX, nearY) >= 0) ? INK : null
    })
}

interface RingCell {
    readonly x: number
    readonly y: number
    readonly dx: number
    readonly dy: number
    readonly dist: number
    /* Along the ring's long axis, and across it toward the viewer */
    readonly along: number
    readonly across: number
}
const paintRing = (sprite: Sprite, shade: (cell: RingCell) => number | null, tilt = TILT, isFront = (across: number): boolean => across >= 0): void => {
    const [cos, sin, front] = [Math.cos(tilt), Math.sin(tilt), createSprite(BIG)]
    paintCells(sprite, ({ x, y, dx, dy, dist }) => {
        const [along, across] = [dx * cos + dy * sin, dy * cos - dx * sin]
        const color = shade({ x, y, dx, dy, dist, along, across })
        if (color === null || !isFront(across)) return color
        setCell(front, x, y, color)
        return null
    })
    stackPlanet(sprite, front)
}

/* On the ring's plane; `slope` turns a distance there into cells on screen */
const onPlane = (along: number, across: number, open: number) => {
    const planeY = across / open
    const radius = Math.hypot(along, planeY)
    return { planeY, radius, slope: Math.hypot(along, planeY / open) / radius }
}

interface FlatCell {
    /* 0–1 from the inner edge to the outer one */
    readonly frac: number
    readonly front: boolean
    readonly shadow: boolean
    readonly dither: number
}
interface FlatOptions {
    readonly tilt?: number
    readonly open?: number
    readonly flip?: boolean
    /* Cells to each side of the middle that a thin ring keeps */
    readonly minHalf?: number
}
const paintFlat = (sprite: Sprite, inner: number, outer: number, shade: (cell: FlatCell) => number | null, { tilt, open = OPEN, flip = false, minHalf = 0 }: FlatOptions = {}): void => {
    const isFront = (across: number): boolean => flip ? across <= 0 : across >= 0
    paintRing(sprite, ({ x, y, dx, dy, along, across }) => {
        const { radius, slope } = onPlane(along, across, open)
        if ((radius < inner || radius > outer) && Math.abs(radius - (inner + outer) * 0.5) / slope > minHalf) return null
        const front = isFront(across)
        const shadow = !front && dx > 1.2 && dy > -1.2 && dx < 6.4 && Math.abs(dy - dx * 0.55) < 2.2
        return shade({ frac: clamp((radius - inner) / (outer - inner), 0, 1), front, shadow, dither: bayer(x, y) })
    }, tilt, isFront)
}

const evenRing = (p: Palette, lift = 0.14) => ({ frac, front, shadow, dither }: FlatCell): number => {
    const crest = Math.sin(frac * Math.PI)
    return shadow ? band(p.shadow, 0.45 + crest * 0.35, dither) : band(p.main, 0.55 + crest * 0.36 + (front ? lift : -lift * 0.6), dither)
}

const distance: Draw = ({ sprite, p, t }) => {
    const inner = 3.9 + t * 3.8
    paintFlat(sprite, inner, inner + 2, evenRing(p))
}

const width: Draw = ({ sprite, p, t }) => {
    paintFlat(sprite, 4.1, 4.9 + t * 4.9, ({ frac, front, shadow, dither }) =>
        shadow ? band(p.shadow, 0.55, dither) : band(p.main, t < 0.14 ? 0.92 : 0.56 + Math.sin(frac * Math.PI) * 0.34 + (front ? 0.12 : -0.06), dither),
    { minHalf: 0.52 * (1 - t / 0.16) })
}

const thickness: Draw = ({ sprite, p, t }) => {
    const [major, halfW, halfH] = [7, 1.85, t * 2.75]
    if (t <= 0.01) {
        paintFlat(sprite, major - halfW, major + halfW, evenRing(p, 0.08))
        return
    }
    // z runs toward the viewer
    const isInside = (along: number, across: number, z: number): boolean =>
        Math.hypot((Math.hypot(along, across * OPEN + z * COS_OPEN) - major) / halfW, (-across * COS_OPEN + z * OPEN) / halfH) <= 1
    const hitAt = (along: number, across: number): number | null => {
        // A thin donut fits between two steps, so its middle plane is one more step
        const plane = across * COS_OPEN / OPEN
        for (let z = 9.25; z >= -9.5; z -= 0.25) {
            const inside = z <= plane && plane <= z + 0.25 && isInside(along, across, plane) ? plane : isInside(along, across, z) ? z : null
            if (inside === null) continue
            let [low, high] = [inside, z + 0.25]
            for (let step = 0; step < 5; step++) {
                const middle = (low + high) * 0.5
                if (isInside(along, across, middle)) low = middle
                else high = middle
            }
            return low
        }
        return null
    }
    paintRing(sprite, ({ x, y, dist, along, across }) => {
        const hit = hitAt(along, across)
        if (hit === null || (dist <= PLANET_R && hit < Math.sqrt(PLANET_R * PLANET_R - dist * dist))) return null
        const [v, w] = [across * OPEN + hit * COS_OPEN, -across * COS_OPEN + hit * OPEN]
        const rho = Math.hypot(along, v)
        const out = (rho - major) / (halfW * halfW)
        const [nu, nv, nw] = [out * along / rho, out * v / rho, w / (halfH * halfH)]
        const size = Math.hypot(nu, nv, nw)
        const [nAlong, nAcross, nz] = [nu / size, (nv * OPEN - nw * COS_OPEN) / size, (nv * COS_OPEN + nw * OPEN) / size]
        const [cos, sin] = [Math.cos(TILT), Math.sin(TILT)]
        // Mostly from above, which keeps the two sides alike
        const lit = (nAlong * cos - nAcross * sin) * -0.1 + (nAlong * sin + nAcross * cos) * -0.85 + nz * 0.52
        return band(p.full, 0.5 + lit * 0.54, bayer(x, y))
    })
}

const density: Draw = ({ sprite, p, t }) => {
    paintFlat(sprite, 4.6, 9.6, ({ frac, front, shadow, dither }) => {
        const fill = 0.11 + t * 0.89 - (t > 0.12 && t < 0.9 ? Math.abs(frac - 0.5) * 0.16 : 0)
        if (dither >= fill) return null
        return shadow ? p.shade : band(p.main, 0.62 + t * 0.25 + (front ? 0.1 : -0.05), dither)
    })
}

const speed: Draw = ({ sprite, p, t, phase }) => {
    const pace = Math.abs(t)
    const turn = t < 0 ? 1 : -1
    // A third of a turn per loop, because the clumps are alike
    const heads = [0, 1, 2].map((clump) => 0.85 + (turn * phase * Math.sign(pace) + clump) * TAU / 3)
    const [cos, sin] = [Math.cos(TILT), Math.sin(TILT)]
    const clumps = heads.map((head) => {
        const [along, across] = [7.3 * Math.cos(head), 7.3 * Math.sin(head) * OPEN]
        return [Math.round(CENTER + along * cos - across * sin) - 1, Math.round(CENTER + along * sin + across * cos) - 1, across] as const
    })
    const trail = 0.22 + pace * 1.15
    paintRing(sprite, ({ x, y, along, across }) => {
        if (clumps.some(([left, top, side]) => x >= left && x <= left + 1 && y >= top && y <= top + 1 && (side >= 0 || across < 0))) return p.bright
        const { planeY, radius, slope } = onPlane(along, across, OPEN)
        if (radius < 4.9 || radius > 9.6) return null
        const angle = Math.atan2(planeY, along)
        const isOn = (lane: number, half: number): boolean => Math.abs(radius - lane) / slope <= half
        if (pace > 0) for (const head of heads) {
            const lag = ((head - angle) * turn % TAU + TAU) % TAU
            const fade = 1 - (lag - 0.08) / (trail - 0.08)
            if (lag > 0.08 && lag < trail && isOn(7.3, 0.55 + fade * 0.4)) return fade > 0.42 ? p.bright : p.light
            if (pace >= 0.4 && lag > 0.16 && lag < 0.16 + (pace - 0.3) * 1.25 && isOn(8.7, 0.55)) return p.light
            if (pace >= 0.72 && lag > 0.2 && lag < 0.2 + (pace - 0.6) * 1.3 && isOn(5.9, 0.55)) return p.light
        }
        return band(p.soft, across >= 0 ? 0.52 : 0.34, bayer(x, y))
    })
}

const roll: Draw = ({ sprite, p, t: degrees }) => {
    paintFlat(sprite, 4.9, 9.4, evenRing(p), { tilt: degrees * RADIAN })
}

const pitch: Draw = ({ sprite, p, t: degrees }) => {
    const open = Math.abs(Math.sin(degrees * RADIAN))
    if (open < 0.07) {
        paintRing(sprite, ({ x, y, along, across }) =>
            Math.abs(along) <= 9.4 && Math.abs(across) <= 0.72 ? band(p.main, 0.82 - Math.abs(across) * 0.35, bayer(x, y)) : null, TILT, () => true)
        return
    }
    paintFlat(sprite, 4.6, 9.4, evenRing(p, 0.16 * Math.cos(degrees * RADIAN)), { open, flip: degrees < 0, minHalf: 0.6 })
}

/* View B: Close-Up */

// The planet's middle, up and left of the sprite, and radii around it
const ARC_CENTER = -5.5
const SLICE = 15.2
const CLEAR = SLICE + 1.05
const [ARC_INNER, ARC_OUTER] = [17.4, 29.2]
const ARC_MIDDLE = (ARC_INNER + ARC_OUTER) / 2

const paintSlice = (sprite: Sprite): void => {
    paintCells(sprite, ({ dist }) => {
        const depth = (SLICE - dist) / 5.2
        return depth < 0 ? null : PLANET[depth > 0.72 ? 3 : depth > 0.44 ? 2 : depth > 0.18 ? 1 : 0]
    }, ARC_CENTER, ARC_CENTER)
}

interface ArcCell {
    readonly radius: number
    /* Cells from the middle of the picture, around the planet and away from it */
    readonly along: number
    readonly off: number
    /* 0–1 from the inner edge to the outer one */
    readonly across: number
    /* Half the width of an unbroken one-cell line around the planet */
    readonly hair: number
    readonly dither: number
}
const paintArc = (sprite: Sprite, shade: (cell: ArcCell) => number | null, inner = ARC_INNER, outer = ARC_OUTER): void => {
    paintSlice(sprite)
    paintCells(sprite, ({ x, y, dx, dy, dist: radius }) => {
        if (radius <= CLEAR || radius < inner || radius > outer) return null
        return shade({
            radius, along: (Math.PI / 4 - Math.atan2(dy, dx)) * ARC_MIDDLE, off: radius - ARC_MIDDLE,
            across: (radius - inner) / (outer - inner), hair: Math.max(dx, dy) / radius / 2, dither: bayer(x, y),
        })
    }, ARC_CENTER, ARC_CENTER)
}

interface Rock {
    readonly along: number
    readonly off: number
    readonly length: number
    readonly width: number
    /* 2 for an ellipse, 1 for a diamond, and less for a shard */
    readonly roundness: number
    readonly seed: number
}
const roundRock = (along: number, off: number, size: number, index: number, seed: number): Rock => {
    const [long, short] = [size * 1.05, size * 0.95]
    return { along, off, length: index % 2 ? short : long, width: index % 2 ? long : short, roundness: 2, seed }
}
const paintRocks = (sprite: Sprite, p: Palette, rocks: readonly Rock[]): void => {
    paintSlice(sprite)
    for (const { along, off, length, width, roundness, seed } of rocks) {
        const angle = Math.PI / 4 - along / ARC_MIDDLE
        const [rockX, rockY] = [ARC_CENTER + (ARC_MIDDLE + off) * Math.cos(angle), ARC_CENTER + (ARC_MIDDLE + off) * Math.sin(angle)]
        const size = Math.max(length, width)
        if (size <= 0.65) {
            putInner(sprite, rockX, rockY, seed > 3 ? p.bright : p.light)
            continue
        }
        const [cos, sin] = [Math.cos(angle - Math.PI / 2), Math.sin(angle - Math.PI / 2)]
        paintCells(sprite, ({ x, y, dx, dy, dist }) => {
            if (dist > size * 1.15 || Math.hypot(x + 0.5 - ARC_CENTER, y + 0.5 - ARC_CENTER) <= CLEAR) return null
            const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin]
            const crag = roundness >= 1.8 && length > 1.2 ? 1 + 0.13 * Math.cos(Math.atan2(v, u) * 3 + seed) : 1
            const edge = (Math.abs(u) / (length * crag)) ** roundness + (Math.abs(v) / (width * crag)) ** roundness
            return edge > 1 ? null : band(p.main, 0.72 - (dx * 0.55 + dy * 0.55) / (size * 1.2) - edge * 0.18, bayer(x, y))
        }, rockX, rockY)
        if (roundness < 1.25) for (const tip of [-0.88, 0.88]) putInner(sprite, rockX + cos * length * tip, rockY + sin * length * tip, p.bright)
    }
}

interface Strand {
    readonly height: number
    readonly away: number
}
/* The strand on top at a cell, or INK where a higher one passes close by */
const topStrand = (strands: readonly Strand[], half: number, halo: number, shade: (strand: Strand) => number): number | null => {
    const near = strands.filter(({ away }) => away <= half + halo).sort((a, b) => b.height - a.height)
    const top = near.find(({ away }) => away <= half)
    if (!top) return null
    return near[0].height > top.height ? INK : shade(top)
}

const SHAPE_SPOTS = [[-7.4, -1.8], [-3.2, 2.6], [0.2, -1.6], [4.2, 2.4], [7.8, -1.6]] as const
const shape: Draw = ({ sprite, p, t }) => {
    paintRocks(sprite, p, SHAPE_SPOTS.map(([along, off], i) => ({ along, off, length: 2.15 + t * 1.65, width: 2.05 - t * 0.95, roundness: 2 - t * 1.15, seed: i * 1.9 + 0.7 })))
}

const scaleSwirl: Draw = ({ sprite, p, t }) => {
    const size = 4 + t * 2.6
    const coil = 2.8 + t
    paintArc(sprite, ({ along, off }) => {
        // Staggered rows, with one curl always in the middle
        const row = Math.round(off / (size * 1.8))
        const shift = row % 2 ? size : 0
        const u = along - shift - Math.round((along - shift) / (size * 2)) * size * 2
        const v = off - row * size * 1.8
        const reach = Math.hypot(u, v)
        if (reach > size) return p.shade
        const arm = reach / coil - Math.atan2(v, u) / TAU
        const wave = Math.cos((arm - Math.floor(arm)) * TAU)
        return wave > 0.55 ? p.bright : wave > 0 ? p.light : p.dark
    })
}

/* `place` runs 0–1 across the lane */
const laneColor = (p: Palette, lane: number, place: number): number => band(p.main, 0.5 + (1 - Math.abs(place - 0.5) * 2) * 0.4 + (lane % 2 ? -0.1 : 0.1), 0.5)

const scaleLane: Draw = ({ sprite, p, t }) => {
    const period = (ARC_OUTER - ARC_INNER) / (5 - t * 3)
    paintArc(sprite, ({ radius, hair }) => {
        const place = (radius - ARC_INNER) / period
        const gap = Math.round(place)
        if (gap > 0 && Math.abs(place - gap) * period < hair + t * 0.4) return p.deep
        const lane = Math.floor(place)
        return laneColor(p, lane, place - lane)
    })
}

const scaleStrand: Draw = ({ sprite, p, t }) => {
    const [sway, frequency, half] = [3.2, TAU / 20.8, 0.54 + t * 1.46]
    paintArc(sprite, ({ along, off, dither }) => {
        const angle = (along + 5.2) * frequency
        const slope = Math.hypot(1, sway * frequency * Math.cos(angle))
        const strands = [1, -1].map((side) => ({ height: Math.cos(angle) * side, away: Math.abs(off - Math.sin(angle) * sway * side) / slope }))
        return topStrand(strands, half, 1.05, ({ height, away }) =>
            band(p.main, 0.88 + height * 0.12 + (height === strands[0].height ? 0.12 : -0.1) - (away / half) ** 2 * 0.55, dither))
    }, ARC_INNER - 0.8, ARC_OUTER + 0.8)
}

const ROCK_SPOTS = [[-8.2, -1.6], [-4.8, 2.8], [-1.5, -2.5], [0.8, 1.8], [4.2, -2.4], [6.6, 2.5], [9.4, -1.5]] as const
const scaleRock: Draw = ({ sprite, p, t }) => {
    paintRocks(sprite, p, ROCK_SPOTS.map(([along, off], i) => roundRock(along, off, 0.55 + t * 1.9, i, i * 2.1 + 1.4)))
}

const scaleWake: Draw = ({ sprite, p, t }) => {
    const period = 3.2 + t * 3.6
    paintArc(sprite, ({ along, off }) => band(p.wide, 0.56 + 0.52 * Math.cos((along * 0.65 + off * 0.76) / period * TAU), 0.5))
}

const detailEdge: Draw = ({ sprite, p, t }) => {
    const amp = t ** 0.75
    const jag = (along: number, seed: number): number =>
        (Math.sin(along * 0.75 + seed) * 0.45 + Math.sin(along * 1.45 - seed * 1.7) * 0.35 + Math.cos(along * 2.3 + seed * 2.1) * 0.25) * amp * 2.9
    paintArc(sprite, ({ along, off, dither }) => {
        const [inner, outer] = [jag(along, 1.2) - 3.6, jag(along, 4.1) + 3.6]
        if (off < inner || off > outer) return amp > 0.45 && off > inner - 0.8 && off < outer + 0.8 && dither < amp * 0.28 ? p.mid : null
        return band(p.main, 0.54 + Math.sin((off - inner) / (outer - inner) * Math.PI) * 0.42, dither)
    }, CLEAR, ARC_OUTER + 1.4)
}

// [sixth of the width, startAt]
const SPLITS = [[3, -1], [5, 0.12], [1, 0.32], [4, 0.52], [2, 0.72]] as const
const detailLane: Draw = ({ sprite, p, t }) => {
    const open = SPLITS.filter(([, start]) => t >= start)
    const edges = [-0.001, ...open.map(([sixth]) => sixth / 6).sort(), 1]
    const [inner, outer] = [ARC_INNER - 0.8, ARC_OUTER + 1.2]
    paintArc(sprite, ({ across, hair }) => {
        for (const [sixth, start] of open) if (Math.abs(across - sixth / 6) * (outer - inner) < hair + (sixth === 3 ? 0.3 : 0)) return t - start > 0.12 ? p.deep : p.shade
        const lane = edges.findIndex((edge) => across <= edge)
        return laneColor(p, lane, (across - edges[lane - 1]) / (edges[lane] - edges[lane - 1]))
    }, inner, outer)
}

const detailWisp: Draw = ({ sprite, p, t }) => {
    paintArc(sprite, ({ across, along, dither }) => {
        const warp = Math.sin(along * 0.24) * 1.15 + (fbm(along * 0.18 + 2.1, across * 2.2 + 1.3, 2, 41) - 0.5) * 1.7
        const wisp = 0.5 + 0.5 * Math.sin(across * 7 * Math.PI + warp)
        const cover = Math.sin(across * Math.PI) ** 0.65 * (0.68 * (1 - t) + (wisp ** 1.4 * 1.45 - 0.28) * t)
        return dither >= cover ? null : band(p.main, 0.62 * (1 - t) + (0.28 + wisp * 0.78) * t, dither)
    })
}

const detailStrand: Draw = ({ sprite, p, t: count }) => {
    const [pitch, half, gap] = [5.4 - count * 0.54, 1.25 - count * 0.09, 5 + count * 0.5]
    paintArc(sprite, ({ along, off }) => {
        // Every lane trades places with a neighbor at each station, first on one side and then on the other
        const station = Math.round(along / gap)
        const turn = along / gap - station + 0.5
        const strands = Array.from({ length: count }, (_, lane) => {
            const step = (lane + station) % 2 ? -1 : 1
            const next = lane + step
            const moves = next >= 0 && next < count ? step : 0
            const middle = (lane + moves * turn * turn * (3 - 2 * turn) - (count - 1) / 2) * pitch
            return {
                height: moves * (station % 2 ? -1 : 1) * Math.sin(turn * Math.PI),
                away: Math.abs(off - middle) / Math.hypot(1, moves * pitch * 6 * turn * (1 - turn) / gap),
            }
        })
        return topStrand(strands, half, 0.75, ({ height, away }) => band(p.main, 0.72 + height * 0.3 - (away / half) ** 2 * 0.2, 0.5))
    }, ARC_INNER - 0.8, ARC_OUTER + 0.8)
}

// [along, off, size at full variety]
const VARIETY = [[-7.6, -1.8, 1], [-4.2, 2.8, 0.06], [-0.8, -2.2, 0.52], [1.4, 2.1, 0.95], [5.1, -2.1, 0.08], [7.2, 2.4, 0.5], [9.5, -1.3, 0.05]] as const
const SPRAY = [[-9.2, 2.2], [-6.1, 0.6], [-2.5, 0.8], [3.1, -0.4], [5.6, 0.9], [8.5, 0.8]] as const
const detailRock: Draw = ({ sprite, p, t }) => {
    const spray = Math.max(0, Math.round((t - 0.3) / 0.7 * SPRAY.length))
    paintRocks(sprite, p, [
        ...VARIETY.map(([along, off, rank], i) => roundRock(along, off, 1.45 * (1 - t) + (0.55 + rank ** 1.3 * 1.98) * t, i, i * 1.7 + 0.6)),
        ...SPRAY.slice(0, spray).map(([along, off], i) => roundRock(along, off, 0.55, i, i + 2)),
    ])
}

// [x, y, startAt, big]
const GLINTS = [[11, 11, 0.04, true], [6, 16, 0.23, true], [16, 6, 0.42, true], [11, 17, 0.6, false], [16, 11, 0.68, false], [6, 11, 0.84, false]] as const
const detailGlint: Draw = ({ sprite, p, t }) => {
    paintArc(sprite, ({ across }) => band([p.shade, p.mid], Math.sin(across * Math.PI), 0.6))
    for (const [x, y, start, big] of GLINTS) {
        const amp = (t - start) / 0.16
        const reach = amp <= 0 ? -1 : amp < 0.35 ? 0 : big && amp >= 1 ? 2 : 1
        for (let arm = 0; arm <= reach; arm++) {
            for (const [dx, dy] of [[-arm, 0], [arm, 0], [0, -arm], [0, arm]]) setCell(sprite, x + dx, y + dy, arm === 2 ? p.light : p.bright)
        }
    }
}

const speedStep = ({ value }: StarKnobLook): number => {
    const pace = Math.abs(value) / 1000
    return pace < 0.025 ? 0 : Math.sign(value) * Math.max(0.1, Math.round(pace * 10) / 10)
}

export const { STAR_KNOBS, STRIPS, stripRate, starKnobPicture } = createKnobSet(ringPalette, {
    distance: { draw: distance },
    width: { draw: width },
    thickness: { draw: thickness },
    density: { draw: density },
    shape: { draw: shape },
    speed: { draw: speed, step: speedStep, strip: true },
    roll: { draw: roll, step: whole(0, 360) },
    pitch: { draw: pitch, step: whole(-90, 90) },
    'scale-swirl': { draw: scaleSwirl },
    'scale-lane': { draw: scaleLane },
    'scale-strand': { draw: scaleStrand },
    'scale-rock': { draw: scaleRock },
    'scale-wake': { draw: scaleWake },
    'detail-edge': { draw: detailEdge },
    'detail-lane': { draw: detailLane },
    'detail-wisp': { draw: detailWisp },
    'detail-strand': { draw: detailStrand, step: ({ at }) => braidStrands(clamp(at, 0, 1)) },
    'detail-rock': { draw: detailRock },
    'detail-glint': { draw: detailGlint },
}, (_, value) => Math.abs(value) < 25 ? 0 : 0.4 + Math.abs(value) / 1000 * 2.2)

/* What a Disk's drawings take from a star, as a ring's six colors */
export const starToRing = ([hot, , , , , vein, spot, inner, middle, outer]: readonly number[]): readonly number[] => [hot, inner, middle, outer, vein, spot]

/* The star's knobs for a Disk around a planet: the ring's four brightest colors in the star's slots, and this file's planet in the middle */
export const diskWear = <K extends { readonly STAR_KNOBS: Readonly<Record<string, StarPainter>> }>(knobs: K, [bright, light, mid, shade]: readonly number[]) => ({
    // Without the ring's two darkest, which an icy ring shares with the planet
    colors: [bright, bright, light, light, mid, mid, shade, light, mid, shade, light, mid],
    knobs: { ...knobs, STAR_KNOBS: Object.fromEntries(Object.entries(knobs.STAR_KNOBS).map(([name, paint]): [string, StarPainter] => [name, (look) => paint({ ...look, body: PLANET })])) },
})
