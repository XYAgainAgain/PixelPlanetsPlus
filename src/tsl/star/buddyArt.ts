import { bayer, fbm } from '../../ui/pixelArt'
import { createRng } from '../../rng'
import type { DitherMode } from '../settings'
import { BUDDIES, spriteBox, type BuddyId, type BuddyPlace } from './buddy'

// Little-endian, so the bytes run R, G, B, A
const ink = (hex: number): number => (0xff000000 | (hex & 255) << 16 | hex & 0xff00 | hex >> 16) >>> 0
type Tones = readonly [lit: number, dusk: number, night: number]
const tones = (hex: number): Tones => {
    const toward = (share: number): number => ink([16, 8, 0].reduce((sum, shift) => {
        const from = hex >> shift & 255
        const night = 0x0c1030 >> shift & 255
        return sum | Math.round(night + (from - night) * share) << shift
    }, 0))
    return [ink(hex), toward(0.66), toward(0.28)]
}

type Points = readonly (readonly [number, number])[]
const pairs = (flat: readonly number[]): Points => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i]!, flat[2 * i + 1]!] as const)
const inside = (points: Points, x: number, y: number): boolean => {
    let within = false
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i]!
        const [bx, by] = points[j]!
        if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) within = !within
    }
    return within
}

// Longitude and latitude
const LAND = [
    // North America
    [-168, 66, -162, 70, -156, 71, -141, 70, -128, 70, -115, 68, -95, 68, -94, 60, -92, 57, -82, 55, -82, 52, -79, 51, -79, 55, -77, 58, -78, 62, -73, 62, -69, 59, -65, 60, -61, 56, -56, 52, -60, 50, -66, 50, -64, 46, -60, 46, -66, 44, -70, 43, -70, 41, -74, 40, -76, 36, -81, 31, -80, 26, -82, 27, -84, 30, -90, 29, -97, 28, -97, 22, -94, 18, -90, 21, -87, 21, -88, 16, -83, 15, -83, 10, -78, 9, -80, 7, -85, 10, -92, 14, -98, 16, -105, 20, -109, 26, -114, 31, -110, 23, -115, 29, -118, 34, -124, 40, -124, 48, -130, 54, -138, 59, -148, 61, -153, 58, -162, 55, -158, 59, -165, 61, -164, 64],
    // Baffin Island, Cuba, and Hispaniola
    [-88, 73, -78, 73, -62, 66, -66, 62, -74, 65, -80, 70],
    [-85, 22, -80, 23, -74, 20, -78, 20],
    [-74, 20, -69, 19, -72, 18],
    // South America
    [-78, 8, -72, 12, -62, 10, -52, 5, -50, 0, -44, -2, -35, -6, -39, -14, -41, -22, -48, -27, -54, -34, -58, -38, -65, -42, -66, -47, -69, -52, -68, -55, -74, -52, -74, -42, -72, -30, -70, -18, -76, -14, -81, -6, -80, 0, -77, 4],
    // Africa, Iberia, and the British Isles
    [-17, 15, -17, 21, -10, 30, -6, 36, 10, 37, 20, 31, 33, 31, 43, 12, 40, -15, 35, -24, 27, -34, 18, -34, 12, -17, 9, 3, -4, 5, -13, 9],
    [-9, 37, -9, 43, -2, 44, 10, 50, 10, 40, 0, 40, -2, 37],
    [-10, 52, -6, 58, 0, 53, -4, 50],
].map(pairs)
const ICE = [[-73, 78, -60, 82, -30, 83, -18, 78, -22, 70, -40, 65, -44, 60, -52, 65, -55, 70, -68, 76], [-24, 65, -14, 66, -18, 63]].map(pairs)

const SEA = tones(0x2f6fd0)
const FOREST = tones(0x4fa052)
const DESERT = tones(0xd2b26a)
const TUNDRA = tones(0x7f9a78)
const SNOW = tones(0xf2f7ff)
const GROUND = [SEA, FOREST, DESERT, TUNDRA, SNOW] as const

const GRAIN = Float32Array.from({ length: 64 * 64 }, createRng(9).next)
/* 0–1, repeating every 64 units; faster than fbm, which hashes with a sine */
const grain = (x: number, y: number): number => {
    const left = Math.floor(x)
    const top = Math.floor(y)
    let across = x - left
    let down = y - top
    across *= across * (3 - 2 * across)
    down *= down * (3 - 2 * down)
    const upper = (top & 63) << 6
    const lower = (top + 1 & 63) << 6
    const near = left & 63
    const far = left + 1 & 63
    const above = GRAIN[upper | near]! * (1 - across) + GRAIN[upper | far]! * across
    return above * (1 - down) + (GRAIN[lower | near]! * (1 - across) + GRAIN[lower | far]! * across) * down
}

// Cells per degree
const FINE = 2
const [MAP_WIDE, MAP_TALL] = [360 * FINE, 180 * FINE]
const stamp = (mask: Uint8Array, points: Points, value: number): void => {
    const rows = points.map(([, lat]) => (90 - lat) * FINE)
    for (let row = Math.floor(Math.min(...rows)); row < Math.min(MAP_TALL, Math.max(...rows)); row++) {
        const lat = 90 - (row + 0.5) / FINE
        const crossings = points.flatMap(([ax, ay], i) => {
            const [bx, by] = points[(i + 1) % points.length]!
            return ay > lat !== by > lat ? [(bx - ax) * (lat - ay) / (by - ay) + ax] : []
        }).sort((one, other) => one - other)
        for (let i = 0; i + 1 < crossings.length; i += 2) mask.fill(value, row * MAP_WIDE + Math.round((crossings[i]! + 180) * FINE), row * MAP_WIDE + Math.round((crossings[i + 1]! + 180) * FINE))
    }
}
let map: Uint8Array | null = null
/* Indexes into GROUND, from the north pole and 180° west */
function* earthMap(): Generator<void, Uint8Array> {
    if (map) return map
    const mask = new Uint8Array(MAP_WIDE * MAP_TALL)
    for (const points of LAND) stamp(mask, points, 1)
    for (const points of ICE) stamp(mask, points, 4)
    const made = new Uint8Array(mask.length)
    for (let row = 0; row < MAP_TALL; row++) {
        const lat = 90 - (row + 0.5) / FINE
        const sway = 1.5 * Math.sin(lat * 0.09)
        // Far from a pole, only this side of the Earth shows
        const last = Math.abs(lat) > 55 ? MAP_WIDE : 210 * FINE
        for (let column = 0; column < last; column++) {
            const lon = (column + 0.5) / FINE - 180
            const wobble = 6 * (grain(lon * 0.12 + 7, lat * 0.12) * 0.65 + grain(lon * 0.3, lat * 0.3) * 0.35 - 0.5)
            const cloud = grain(lon * 0.035 + sway + 46, lat * 0.11) * 0.55 + grain(lon * 0.08 + sway, lat * 0.24 + 9) * 0.3 + grain(lon * 0.18, lat * 0.5) * 0.15
            const shift = Math.round(wobble * 0.3 * FINE)
            const ground = mask[Math.min(MAP_TALL - 1, Math.max(0, row - shift)) * MAP_WIDE + (column + shift + MAP_WIDE) % MAP_WIDE]!
            const dry = lon > -20 ? lat > 14 + wobble && lat < 36 : lon < -100 ? lat > 23 && lat < 42 + wobble : lon < -65 && lat < -16 && lat > -45
            made[row * MAP_WIDE + column] = Math.abs(lat) > 77 + wobble || cloud > 0.67 || ground === 4 ? 4 : !ground ? 0 : lat > 57 + wobble ? 3 : dry ? 2 : 1
        }
        yield
    }
    return map = made
}

// Degrees from the north pole to each band's lower edge
const BANDS = [[24, 0x9c8a80], [40, 0xcdb9a0], [52, 0xb98a64], [62, 0xe9dcc2], [76, 0xa9643f], [86, 0xdcc3a0], [97, 0xf3e8d2], [108, 0xb5724a], [120, 0xe9d8ba], [138, 0xc39c78], [156, 0xd8c6aa], [180, 0x8f8078]] as const
const JOVIAN = BANDS.map(([edge, hex]) => [edge, tones(hex)] as const)
const RED_SPOT = tones(0xc6503a)
const SUNSHINE = [0xfff6c8, 0xffdf6e, 0xffb93c, 0xf08a24].map(ink)
const SUNSPOT = ink(0xa8501c)

const DEGREE = Math.PI / 180
const TURN = Math.PI * 2
const LEAN_SIN = Math.sin(14 * DEGREE)
const LEAN_COS = Math.cos(14 * DEGREE)
const TIP_SIN = Math.sin(18 * DEGREE)
const TIP_COS = Math.cos(18 * DEGREE)
// Map row starts, by the sine of latitude
const SINES = 4096
const ROWS = Int32Array.from({ length: SINES + 1 }, (_, i) => Math.min(MAP_TALL - 1, Math.floor((90 - Math.asin(i / SINES * 2 - 1) / DEGREE) * FINE)) * MAP_WIDE)
/* Radians, within 0.3° */
const quickAngle = (y: number, x: number): number => {
    const [tall, wide] = [Math.abs(y), Math.abs(x)]
    const slope = tall < wide ? tall / wide : wide / (tall || 1)
    const angle = slope * (0.9724 - 0.1919 * slope * slope)
    const quarter = tall < wide ? angle : Math.PI / 2 - angle
    const half = x < 0 ? Math.PI - quarter : quarter
    return y < 0 ? -half : half
}
type Shade = (x: number, y: number, z: number, rank: number) => number
const lit = (surface: Tones, x: number, y: number, z: number, rank: number): number => {
    // The star is on the left; paintEarth repeats this
    const light = -0.72 * x - 0.2 * y + 0.66 * z + (rank - 0.5) * 0.3
    return surface[light > 0.34 ? 0 : light > 0.02 ? 1 : 2]
}
const cloudy = (x: number, y: number): boolean => grain(x * 3 + 5, y * 9) > 0.62
const SHADES: Partial<Record<BuddyId, Shade>> = {
    // Only the near edge; paintEarth draws the whole ball
    earth: (x, y, z, rank) => lit(cloudy(x, y) ? SNOW : SEA, x, y, z, rank),
    jupiter: (x, y, z, rank) => {
        const down = 90 + Math.asin(y * 0.99 + x * 0.05) / DEGREE
        const spot = ((x - 0.3) / 0.2) ** 2 + ((y - 0.36) / 0.105) ** 2
        const waves = down + 1.6 * Math.sin(x * 9 + down * 0.2) + 1.1 * Math.sin(x * 21 - down * 0.4) + (rank - 0.5) * 3
        return lit(spot < 1 ? RED_SPOT : (JOVIAN.find(([edge]) => waves < edge) ?? JOVIAN[JOVIAN.length - 1]!)[1], x, y, z, rank)
    },
    sun: (x, y, z, rank) => {
        const spotted = ((x + 0.35) / 0.07) ** 2 + ((y + 0.28) / 0.05) ** 2 < 1 || ((x - 0.28) / 0.09) ** 2 + ((y - 0.24) / 0.055) ** 2 < 1
        return spotted ? SUNSPOT : SUNSHINE[Math.min(3, Math.max(0, Math.floor((1 - z) * 3.4 + rank)))]!
    },
}

// km east and north of the southwest corner
const ISLAND = pairs([0.3, 0, 0, 1.3, 0.6, 3.2, 0.8, 4.7, 1.1, 6.3, 2, 7.9, 3, 9.7, 3.9, 11.4, 4.9, 13.3, 5.8, 14.9, 6.1, 16.6, 7, 18.3, 7.7, 19.7, 9.1, 19.2, 8.8, 18.1, 7.8, 16.6, 7.1, 14.9, 7.1, 13.3, 7.2, 11.9, 7.6, 11.1, 6.9, 9.8, 6.4, 9, 6.4, 8.4, 5.2, 6.6, 4.3, 5.3, 3.8, 3.8, 4, 2.9, 3.5, 1.1, 1.6, 0.9, 0.5, 0])
const PARK = pairs([3.1, 7.5, 3.8, 7.1, 5.9, 10.7, 5.1, 11.1])
const [BLOCK, STREET, TOWER, GRASS] = [0xd6d0c4, 0x9d979a, 0xfbf6e6, 0x5fb35a].map(ink) as [number, number, number, number]
const PEAK = pairs([0, 0, 1.2, 1.9, 2.4, 3.2, 3.5, 5.2, 4.3, 6.6, 5, 7.2, 5.5, 7.3, 6.1, 8.2, 6.7, 8.849, 7.2, 8.7, 8, 7.9, 8.8, 7.95, 9.5, 8.5, 10.1, 7.5, 11, 5.7, 12.4, 3.2, 14, 0])
const ROCK = tones(0x8a8494)

// `cell` is km per art pixel
const LANDS: Partial<Record<BuddyId, (east: number, up: number, rank: number, cell: number) => number>> = {
    manhattan: (east, up, rank, cell) => {
        // In a small picture, any land in the cell counts, so the narrow tips stay
        const spots = cell > 0.2 ? [0, -0.4 * cell, 0.4 * cell] : [0]
        if (!spots.some((x) => spots.some((y) => inside(ISLAND, east + x, up + y)))) return 0
        if (inside(PARK, east, up)) return GRASS
        // The avenues run 29° east of north
        const along = up * Math.cos(29 * DEGREE) + east * Math.sin(29 * DEGREE)
        const across = east * Math.cos(29 * DEGREE) - up * Math.sin(29 * DEGREE)
        const tall = up < 2 || (up > 5.2 && up < 7.2)
        const block = (Math.floor(across / 0.28) + Math.floor(along / 0.4)) % 2 === 0
        return block ? tall && rank > 0.4 ? TOWER : BLOCK : STREET
    },
    everest: (east, up, rank) => {
        if (!inside(PEAK, east, up)) return 0
        const rough = fbm(east * 1.1, up * 1.1, 4, 3) - 0.5
        const ridge = 6.7 + (8.849 - up) * 0.18 + rough * 2.4
        const side = east < ridge ? 0 : 1
        const snowy = up + rough * 4 + (rank - 0.5) * 0.8 > (side ? 5.9 : 5)
        return (snowy ? SNOW : ROCK)[up < 1.6 + rough * 3 ? 2 : side]!
    },
}
const PLAIN: Readonly<Record<BuddyId, number>> = {
    earth: ink(0x6ea8ff), jupiter: ink(0xe0c39a), sun: SUNSHINE[1]!, earthOrbit: ink(0xa8d8ff), marsOrbit: ink(0xffb08a), manhattan: TOWER, everest: SNOW[0],
}
const DARK = ink(0x0b0a18)

// Departure Mono's 11 px bitmaps, a base-32 digit a row
const GLYPHS: Readonly<Record<string, string>> = {
    "'": '4440000000', E: 'vggugggv00', J: '711111he00', M: 'hhrllhhh00', S: 'ehge11he00', T: 'v444444400', a: '00e1fhjd00', b: 'ggmphhpm00', e: '00ehvghe00',
    h: 'ggmphhhh00', i: '40s4444v00', n: '00mphhhh00', o: '00ehhhhe00', p: '00mphhpmgg', r: '00rc888u00', s: '00ehe1he00', t: '88v8889600', u: '00hhhhjd00', v: '00hhhaa400',
}

type Ranks = readonly [number, number, number, number]
/* Several times faster than a per-cell Shade */
function* paintEarth(cells: Uint32Array, stride: number, at: number, size: number, ranksOf: (y: number) => Ranks): Generator<void> {
    const ground = yield* earthMap()
    const [lights, dusks, nights] = [0, 1, 2].map((tone) => Uint32Array.from(GROUND, (each) => each[tone]!)) as [Uint32Array, Uint32Array, Uint32Array]
    const step = 2 / size
    // 78° W in the middle, a turn ahead to stay positive
    const middle = (180 - 78 + 360) * FINE
    const perRadian = MAP_WIDE / TURN
    for (let row = 0; row < size; row++) {
        const y = (row + 0.5) * step - 1
        const chord = 1 - y * y
        const first = Math.ceil((1 - Math.sqrt(chord)) / step - 0.5)
        const jitter = ranksOf(row).map((rank) => (rank - 0.5) * 0.3 - 0.2 * y)
        const [lean, rise] = [y * LEAN_SIN, -y * LEAN_COS]
        const start = row * stride + at
        for (let column = first; column < size - first; column++) {
            const x = (column + 0.5) * step - 1
            const rest = chord - x * x
            const z = rest > 0 ? Math.sqrt(rest) : 0
            const up = x * LEAN_SIN + rise
            const angle = quickAngle(x * LEAN_COS + lean, z * TIP_COS - up * TIP_SIN)
            const place = ground[ROWS[(up * TIP_COS + z * TIP_SIN + 1) * (SINES / 2) | 0]! + (middle + angle * perRadian | 0) % MAP_WIDE]!
            const light = 0.66 * z - 0.72 * x + jitter[column & 3]!
            cells[start + column] = (light > 0.34 ? lights : light > 0.02 ? dusks : nights)[place]!
        }
        yield
    }
}

/* RGBA, top row first. Yields between rows, except on an orbit. */
export function* paintBuddy(place: BuddyPlace, dither: DitherMode, labeled: boolean): Generator<void, Uint32Array> {
    const { id, shape, fit, across, line, label } = place
    const { x: left, width, height } = spriteBox(place, labeled)
    const cells = new Uint32Array(width * height)
    const block = (x: number, y: number, size: number, color: number): void => {
        for (let row = Math.max(0, y); row < Math.min(height, y + size); row++) cells.fill(color, row * width + Math.max(0, x), row * width + Math.min(width, x + size))
    }
    const rankOf = (x: number, y: number): number => dither === 'off' ? 0.5 : dither === 'checker' ? 0.25 + ((x + y) & 1) / 2 : bayer(x, y)
    const at = place.x - left
    // Every pattern repeats within 4 cells
    const ranksOf = (y: number): Ranks => [rankOf(0, y), rankOf(1, y), rankOf(2, y), rankOf(3, y)]
    const fill = function* (shade: (x: number, y: number, rank: number) => number): Generator<void> {
        for (let y = 0; y < place.height; y++) {
            const ranks = ranksOf(y)
            for (let x = 0; x < place.width; x++) cells[y * width + at + x] = shade(x, y, ranks[x & 3]!)
            yield
        }
    }
    const dashes = (radius: number, x: number, y: number, from: number, to: number): void => {
        const count = Math.min(48, Math.max(6, Math.round(radius / line / 2)))
        const steps = Math.ceil((to - from) * radius * 2)
        for (const [grown, color] of [[line, DARK], [0, PLAIN[id]]] as const) {
            for (let step = 0; step < steps; step++) {
                const angle = from + (to - from) * step / steps
                if (fit === 'whole' && angle / (2 * Math.PI) * count % 1 > 0.6) continue
                if (fit === 'edge' && Math.floor(step / (line * 10)) % 2) continue
                block(at + Math.floor(x + radius * Math.cos(angle) - line / 2 + 0.5) - grown, Math.floor(y + radius * Math.sin(angle) - line / 2 + 0.5) - grown, line + 2 * grown, color)
            }
        }
    }
    const middle = place.height / 2
    if (fit === 'dot') yield* fill(() => PLAIN[id])
    else if (shape === 'orbit') {
        const radius = across / 2
        const reach = Math.asin(Math.min(1, middle / radius))
        if (fit === 'whole') dashes(radius, middle, middle, 0, 2 * Math.PI)
        else dashes(radius, radius + 2 * line, middle, Math.PI - reach, Math.PI + reach)
    } else if (shape === 'land') {
        const { wide, tall } = BUDDIES[id]
        yield* fill((x, y, rank) => LANDS[id]!((x + 0.5) * wide / place.width, (place.height - y - 0.5) * tall / place.height, rank, tall / place.height))
    } else if (fit === 'whole' && id === 'earth') yield* paintEarth(cells, width, at, place.width, ranksOf)
    else if (fit === 'whole') {
        yield* fill((x, y, rank) => {
            const u = (x + 0.5) / place.width * 2 - 1
            const v = (y + 0.5) / place.height * 2 - 1
            const rest = 1 - u * u - v * v
            return rest > 0 ? SHADES[id]!(u, v, Math.sqrt(rest), rank) : 0
        })
    } else {
        const radius = across / 2
        yield* fill((x, y, rank) => {
            const v = y + 0.5 - middle
            const depth = (x + 0.5 - radius + Math.sqrt(radius * radius - v * v)) / place.width
            if (depth <= 0 || rank < (Math.hypot(depth, v / middle) - 0.55) / 0.45) return 0
            return SHADES[id]!(depth * 0.9 - 0.55, v / middle * 0.6, id === 'sun' ? 0.25 + depth : 0.7, rank)
        })
    }
    if (labeled) {
        const { text, size } = label
        for (const [grown, color] of [[size, DARK], [0, ink(0xffffff)]] as const) {
            for (const [index, letter] of [...text].entries()) {
                for (const [row, bits] of [...GLYPHS[letter] ?? ''].entries()) {
                    for (let column = 0; column < 5; column++) {
                        if (parseInt(bits, 32) >> (4 - column) & 1) block(label.x - left + (1 + index * 7 + column) * size - grown, label.y - place.y + (1 + row) * size - grown, size + 2 * grown, color)
                    }
                }
            }
        }
    }
    return cells
}
