/* Free of three.js, so the link codec can share it. Lengths are planet widths unless marked. */
import { createRng, deriveSeed } from '../../rng'
import { toHex, toLch } from '../oklch'
import { RING_LIMITS } from '../settings'

// Links store a style by its place here: add new ones at the end and never reorder.
export const STYLE_IDS = ['classic', 'bands', 'dust', 'braid', 'rubble', 'broken', 'ice'] as const
export type StyleId = typeof STYLE_IDS[number]

type RockyStyle = 'rubble' | 'broken'
export type SheetStyle = Exclude<StyleId, RockyStyle>
export const isRocky = (style: StyleId): style is RockyStyle => style === 'rubble' || style === 'broken'

export const STRANDS = 5
export const braidStrands = (detail: number): number => 2 + Math.round(detail * (STRANDS - 2))

export type Swatches = readonly [string, string, string, string, string, string]

export interface RingSpec {
    readonly style: StyleId
    readonly on: boolean
    readonly shadow: boolean
    // From the planet's surface to the inner edge
    readonly distance: number
    readonly width: number
    // Height against width: 1 is a round torus
    readonly thickness: number
    readonly density: number
    readonly scale: number
    readonly detail: number
    readonly shape: number
    readonly speed: number
    // Lies in the planet's equatorial plane, which sets roll to 0 and pitch to the planet's tip
    readonly equatorial: boolean
    // Degrees, clockwise from the planet's tilt
    readonly roll: number
    // Degrees: 0 is edge-on, 90 is face-on, and negative tips the near half up
    readonly pitch: number
    readonly seed: number
    readonly colors: Swatches
}

export const PALETTES = {
    sand: ['#eec39a', '#b37a50', '#8f563b', '#553036', '#322337', '#222034'],
    ice: ['#faffff', '#c7d4e1', '#928fb8', '#5e70a5', '#404973', '#2b2f54'],
    rock: ['#b9bed6', '#8a96b4', '#5f7694', '#4c6885', '#3a3f5e', '#25273d'],
    ember: ['#ffd27a', '#ff8933', '#e64539', '#ad2f45', '#52333f', '#2b1c2b'],
    moss: ['#e6f2a2', '#a9c45f', '#63ab3f', '#3b7d4f', '#2f5753', '#202c3a'],
    rose: ['#fff0e6', '#f2b5c4', '#c9789f', '#8a4a86', '#553566', '#2c2244'],
    lagoon: ['#f5ffe8', '#9be8d2', '#4fa4b8', '#2f6f9a', '#2a4270', '#1d2445'],
    gold: ['#fff6c8', '#ffd541', '#df9a2c', '#a65a2e', '#5c3330', '#2e2030'],
} as const satisfies Record<string, Swatches>
export type PaletteId = keyof typeof PALETTES

// Link steps per unit of every curved value
export const RING_UNITS = 100_000

/* A slider's 0–1000 position against its value, so equal drags feel equal across a wide range. */
export interface Curve { read: (position: number) => number, place: (value: number) => number }
const STEPS = 1000
// 3 significant digits, then the link's step, so every slider value survives a link exactly
const rounded = (value: number): number => Math.round(Number(value.toPrecision(3)) * RING_UNITS) / RING_UNITS
const powerCurve = ([, max]: readonly [number, number], power: number): Curve => ({
    read: (position) => Math.sign(position) * rounded(max * (Math.abs(position) / STEPS) ** power) + 0,
    place: (value) => Math.round(Math.sign(value) * (Math.abs(value) / max) ** (1 / power) * STEPS),
})
const logCurve = ([min, max]: readonly [number, number]): Curve => ({
    read: (position) => rounded(min * (max / min) ** (position / STEPS)),
    place: (value) => Math.round(Math.log(value / min) / Math.log(max / min) * STEPS),
})

export const CURVES = {
    distance: powerCurve(RING_LIMITS.distance, 2.4),
    width: logCurve(RING_LIMITS.width),
    thickness: powerCurve(RING_LIMITS.thickness, 2),
    density: powerCurve(RING_LIMITS.density, 1),
    scale: logCurve(RING_LIMITS.scale),
    detail: powerCurve(RING_LIMITS.detail, 1),
    speed: powerCurve(RING_LIMITS.speed, 1.5),
} as const
export type CurvedKey = keyof typeof CURVES
export const CURVED_KEYS = Object.keys(CURVES) as CurvedKey[]

// Turns per loop of the inner edge at full speed
export const FULL_SPEED = 1.5
export const MATCH_PLANET_SPEED = Math.round(-RING_UNITS / FULL_SPEED) / RING_UNITS
/* Spans the Rotation slider's two stops beside the match, since none lands exactly on it. */
export const matchesPlanet = (speed: number): boolean => Math.abs(speed - MATCH_PLANET_SPEED) < 1.5e-3

export interface Host {
    readonly radius: number
    // Degrees, clockwise, as the planet's layers turn
    readonly tilt: number
    readonly pixels: number
    // Degrees the north pole leans toward the viewer
    readonly tip: number
}

// Every ring host fills its quad.
export const HOST_RADIUS = 0.5

// Widths the body reaches past each rim. Dust's rims wander outward by up to this.
export const RIM_PADS = { dust: 0.15 } as const satisfies Partial<Record<StyleId, number>>
const padOf = ({ style, width }: RingSpec): number => width * ((RIM_PADS as Partial<Record<StyleId, number>>)[style] ?? 0)

export const LEAST_ROCK = 0.75
// Radius in pixels before the shard's taper and shortest axis.
export const LEAST_SHARD = 0.89
export const SHARD_LENGTH = 1.8
export const ROCK_PUSH = 0.95
export const ROCK_BASE = 0.85
export const largestRock = ({ scale, width }: RingSpec): number => Math.min(scale * 0.5, width * 0.6)

const overhang = (ring: RingSpec, pixels: number): number => {
    if (!isRocky(ring.style)) return 0
    const largest = largestRock(ring)
    const rounded = Math.max(largest, LEAST_ROCK / pixels) * (ROCK_BASE + ROCK_PUSH / 2) * 1.04
    const sharp = Math.max(largest, LEAST_SHARD / pixels) * SHARD_LENGTH
    return rounded * (1 - ring.shape) + sharp * ring.shape
}

export const innerEdge = ({ distance }: RingSpec, { radius }: Host): number => radius + distance
/* Radial extent including the style's rim or rock overhang. */
export const outerEdge = (ring: RingSpec, host: Pick<Host, 'radius' | 'pixels'>): number =>
    host.radius + ring.distance + ring.width + padOf(ring) + overhang(ring, host.pixels)

/* A flat sheet still needs enough height to show edge-on. */
export const halfHeight = (ring: RingSpec, { pixels }: Pick<Host, 'pixels'>): number =>
    Math.max(ring.thickness * ring.width / 2, 0.6 / pixels) + overhang(ring, pixels)

const RADIAN = Math.PI / 180

export interface Tilt {
    // View-space axes: x right, y up, z toward the viewer. `along` is the ellipse's long axis.
    along: readonly [number, number, number]
    pole: readonly [number, number, number]
}
/* Roll counts clockwise from the planet's tilt, so a ring at 0 lies along the planet's bands. */
export const tiltOf = (ring: RingSpec, { tilt, tip }: Host): Tilt => {
    const turned = ((ring.equatorial ? 0 : ring.roll) + tilt) * RADIAN
    const [c, s] = [Math.cos(turned), Math.sin(turned)]
    const pitch = ring.equatorial ? tip : ring.pitch
    const [flat, up] = [Math.cos(pitch * RADIAN), Math.sin(pitch * RADIAN)]
    return { along: [c, -s, 0], pole: [s * flat, c * flat, up] }
}

/* Whether two rings draw alike on a host: a locked ring's stored roll and pitch don't count where the lock overrides them. */
export const sameRing = (a: RingSpec | null, b: RingSpec | null, { tip }: Partial<Pick<Host, 'tip'>> = {}): boolean => {
    if (a === null || b === null) return a === b
    const drawn = (ring: RingSpec): RingSpec => ring.equatorial ? { ...ring, roll: 0, pitch: tip ?? ring.pitch } : ring
    const [left, right] = [drawn(a), drawn(b)]
    return (Object.keys(left) as (keyof RingSpec)[]).every((key) =>
        (key === 'shape' && !isRocky(left.style) && !isRocky(right.style)) || JSON.stringify(left[key]) === JSON.stringify(right[key]))
}

export const FRAME_MARGIN = 1.06

/* The farthest the ring reaches from the planet's center in any pose, so no drag can push it out of the frame. */
export const farthest = (ring: RingSpec, host: Pick<Host, 'radius' | 'pixels'>): number =>
    Math.hypot(outerEdge(ring, host), halfHeight(ring, host))

/* Whether a picture holding these rings whole fits under `limit` art pixels on a side. Hidden rings count, so showing one never cuts it off. */
export const ringsFit = (rings: readonly RingSpec[], pixels: number, limit: number): boolean =>
    rings.every((ring) => ringFrameCells(ring, pixels) <= limit)

/* The square frame that holds the ring, in art pixels. Its margins are whole cells, so the planet keeps its grid. */
export const ringFrameCells = (ring: RingSpec, pixels: number): number => {
    const wanted = 2 * FRAME_MARGIN * farthest(ring, { radius: HOST_RADIUS, pixels }) * pixels
    return pixels + 2 * Math.ceil(Math.max(0, wanted - pixels) / 2)
}

export const defaultRing = (): RingSpec => ({
    style: 'bands', on: true, shadow: true, equatorial: true, distance: 0.22, width: 0.85, thickness: 0, density: 0.6, scale: 0.07,
    detail: 0.5, shape: 0, speed: MATCH_PLANET_SPEED, roll: 0, pitch: 17, seed: 7, colors: PALETTES.sand,
})

/* Deep-Fold's gas giant ring: the same size, tilt, and colors. Roll 320 is 40° counterclockwise. */
export const standingRing = (): RingSpec => ({
    style: 'classic', on: true, shadow: true, equatorial: false, distance: 0.238, width: 0.843, thickness: 0, density: 0.5, scale: 0.0714,
    detail: 0.5, shape: 0, speed: 0.2, roll: 320, pitch: 10, seed: 3, colors: PALETTES.sand,
})

const DEEP_HUE = 285
const STEP_CHROMA = [0.55, 0.85, 1, 0.95, 0.75, 0.55] as const
const STEP_COOLING = [0, 0.05, 0.1, 0.18, 0.27, 0.35] as const

/* Six steps from light to deep in one of the palette's hues, so the ring belongs to its planet. */
export const seededRingColors = (seed: number, palette: readonly string[]): Swatches => {
    const rng = createRng(deriveSeed(seed, 82)).next
    const colors = palette.map(toLch)
    const vivid = [...colors].sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, Math.ceil(colors.length / 2)))
    const [, anchorChroma, anchorHue] = vivid[Math.floor(rng() * vivid.length)] ?? [0.6, 0, 0]
    const hue = anchorHue + (rng() - 0.5) * 24
    const chroma = Math.min(0.12, Math.max(0.025, anchorChroma)) * (0.8 + 0.3 * rng())
    const lights = colors.map(([light]) => light)
    const top = Math.min(0.96, Math.max(0.78, ...lights))
    const bottom = Math.max(0.16, Math.min(0.3, ...lights))
    return STEP_CHROMA.map((share, i) => {
        const turned = hue + (((DEEP_HUE - hue) % 360 + 540) % 360 - 180) * STEP_COOLING[i]!
        return toHex([top - (top - bottom) * (i / 5) ** 0.9, chroma * share, ((turned % 360) + 360) % 360])
    }) as unknown as Swatches
}

// The standing ring, the default, and the Gas Giant presets' rings
const RING_TEMPLATES: readonly Omit<RingSpec, 'on' | 'shadow' | 'equatorial' | 'seed' | 'colors' | 'shape'>[] = [
    { style: 'classic', distance: 0.238, width: 0.843, thickness: 0, density: 0.5, scale: 0.0714, detail: 0.5, speed: MATCH_PLANET_SPEED, roll: 320, pitch: 10 },
    { style: 'bands', distance: 0.22, width: 0.85, thickness: 0, density: 0.6, scale: 0.07, detail: 0.5, speed: MATCH_PLANET_SPEED, roll: 0, pitch: 17 },
    { style: 'bands', distance: 0.2, width: 0.95, thickness: 0, density: 0.62, scale: 0.075, detail: 0.55, speed: MATCH_PLANET_SPEED, roll: 20, pitch: 27 },
    { style: 'bands', distance: 0.45, width: 0.28, thickness: 0, density: 0.45, scale: 0.05, detail: 0.5, speed: MATCH_PLANET_SPEED, roll: 340, pitch: 8 },
    { style: 'dust', distance: 0.16, width: 0.7, thickness: 0, density: 0.5, scale: 0.12, detail: 0.6, speed: MATCH_PLANET_SPEED, roll: 15, pitch: 14 },
]
export const SEEDED_FIT = { pixels: 2048, cells: 8192 } as const
// Slider positions a seeded value may stray from its template's
const RING_SPREAD: Record<CurvedKey, number> = { distance: 70, width: 80, thickness: 0, density: 90, scale: 70, detail: 140, speed: 80 }

/* `kept` is the ring being rerolled: a ring locked to the equator keeps its pitch, which the lock may leave to the planet. */
export const seededRing = (seed: number, palette: readonly string[], kept?: Pick<RingSpec, 'equatorial' | 'pitch' | 'on' | 'shadow'>): RingSpec => {
    const rng = createRng(deriveSeed(seed, 81)).next
    const template = RING_TEMPLATES[Math.floor(rng() * RING_TEMPLATES.length)]!
    const curved = Object.fromEntries(CURVED_KEYS.map((key) => {
        const position = CURVES[key].place(template[key]) + Math.round((rng() * 2 - 1) * RING_SPREAD[key])
        const [low, high] = [CURVES[key].place(RING_LIMITS[key][0]), CURVES[key].place(RING_LIMITS[key][1])]
        return [key, CURVES[key].read(Math.min(high, Math.max(low, position)))]
    })) as Record<CurvedKey, number>
    const thickness = rng() < 0.2 ? CURVES.thickness.read(Math.round(150 + 200 * rng())) : 0
    const roll = Math.round(((rng() < 0.5 ? -1 : 1) * (8 + 40 * rng()) + 360) % 360)
    const pitch = Math.round(6 + 24 * rng())
    const equatorial = kept?.equatorial ?? true
    const ring: RingSpec = {
        ...curved, shape: 0, style: template.style, thickness, on: kept?.on ?? true, shadow: kept?.shadow ?? true, equatorial,
        speed: equatorial ? MATCH_PLANET_SPEED : curved.speed,
        roll: equatorial ? 0 : roll, pitch: equatorial ? kept?.pitch ?? template.pitch : pitch,
        seed: Math.floor(rng() * (RING_LIMITS.seed[1] + 1)), colors: seededRingColors(seed, palette),
    }
    // Narrowed until the frame fits the texture ceiling at the most Pixels
    let width = CURVES.width.place(ring.width)
    while (width > 10 && ringFrameCells({ ...ring, width: CURVES.width.read(width) }, SEEDED_FIT.pixels) > SEEDED_FIT.cells) width -= 10
    return { ...ring, width: CURVES.width.read(width) }
}

export interface StyleInfo {
    label: string
    about: string
    scaleIs: string
    detailIs: string
}
export const STYLES: Record<StyleId, StyleInfo> = {
    classic: { label: 'Classic', about: 'The original gas giant ring', scaleIs: 'Swirl Size', detailIs: 'Rough Edges' },
    bands: { label: 'Bands', about: 'Crisp ringlets with real gaps', scaleIs: 'Ringlet Width', detailIs: 'Fine Ringlets' },
    dust: { label: 'Dust', about: 'A haze that fades through the dither', scaleIs: 'Wisp Size', detailIs: 'Wispiness' },
    braid: { label: 'Braid', about: 'Strands that wind around each other', scaleIs: 'Strand Width', detailIs: 'Strands' },
    rubble: { label: 'Rubble', about: 'An asteroid belt', scaleIs: 'Largest Rock', detailIs: 'Size Variety' },
    broken: { label: 'Broken', about: 'Clumps of chunks with tails of smaller bits', scaleIs: 'Largest Chunk', detailIs: 'Size Variety' },
    ice: { label: 'Ice', about: 'Slanted wakes of frost with sparkling glints', scaleIs: 'Wake Size', detailIs: 'Glints' },
}
