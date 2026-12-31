/* Free of three.js, so the link codec can share it. Lengths are planet widths unless marked. */
import { createRng, deriveSeed } from '../../rng'
import type { DiskDetails } from '../disk/spec'
import { toHex, toLch } from '../oklch'
import { RING_LIMITS } from '../settings'

// Links store a style by its place here: only append
export const STYLE_IDS = ['classic', 'bands', 'dust', 'braid', 'rubble', 'broken', 'ice', 'disk'] as const
export type StyleId = typeof STYLE_IDS[number]

type RockyStyle = 'rubble' | 'broken'
export type SheetStyle = Exclude<StyleId, RockyStyle | 'disk'>
export const isRocky = (style: StyleId): style is RockyStyle => style === 'rubble' || style === 'broken'
/* A body wears one at most */
export const isDisk = (ring: RingSpec): ring is DiskRing => ring.style === 'disk'

export const STRANDS = 5
export const braidStrands = (detail: number): number => 2 + Math.round(detail * (STRANDS - 2))

export type Swatches = readonly [string, string, string, string, string, string]

export interface RingSpec {
    readonly style: StyleId
    readonly on: boolean
    readonly shadow: boolean
    // From HostBody.radius to the inner edge
    readonly distance: number
    readonly width: number
    // Height against width: 1 is a round torus. On a Disk, its flare.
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
    // Degrees: 0 edge-on, 90 face-on, negative tips the near half up. An equatorial Disk counts from the equator.
    readonly pitch: number
    readonly seed: number
    readonly colors: Swatches
    // Only on a Disk, whose knobs are read through disk/spec.ts
    readonly disk?: DiskDetails
    // In a group, the ID of the star that wears it, or EVERYONE. Absent, the first star wears it.
    readonly circles?: string
    // In a group, loops that edits left it ahead of the clock
    readonly shift?: number
}
/* Host of a ring around a whole group */
export const EVERYONE = 'all'
export type DiskRing = RingSpec & { readonly disk: DiskDetails }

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

/* A slider's position against its value, so equal drags feel equal across a wide range */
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
/* Spans the Rotation slider's two stops beside the match, since none lands exactly on it */
export const matchesPlanet = (speed: number): boolean => Math.abs(speed - MATCH_PLANET_SPEED) < 1.5e-3
/* Of the inner edge, per host loop. Negative is clockwise from the north. */
export const turnsPerLoop = (speed: number, { turns, pace = 1 }: Pick<HostBody, 'turns' | 'pace'>): number => matchesPlanet(speed) ? turns : speed * FULL_SPEED * pace

// Radial size and aspect of the largest turning cell, in units of Scale. Mirrors styles.ts.
const COARSEST_CELL = { classic: [2.8, 1], bands: [1.4, 9], dust: [3, 2.6] } as const
// Steps in one turn: the calmest strand's waves, a lane's rocks, the fewest clumps. Mirrors shaderRing.ts and rocks.ts.
const STEPS_PER_TURN = { braid: 2, rubble: 18, broken: 2.6 } as const
// Mirrors WAKE_ACROSS_WIDE in styles.ts
const WIDEST_WAKE = 3.24
/* The most host loops an export spans for a slow ring, and the live view's floor */
export const LONG_LOOP = 16

const stepsPerTurn = ({ style, distance, width, scale }: RingSpec, hostRadius: number): number => {
    const inner = hostRadius + distance
    if (style === 'ice') {
        // Mirrors the wakes of `ice` in styles.ts
        const middle = inner + width / 2
        const across = Math.min(scale * 0.95, width * 0.11) * WIDEST_WAKE
        return inner / middle * Math.max(6, Math.round(2 * Math.PI * middle / across))
    }
    if (!(style in COARSEST_CELL)) return STEPS_PER_TURN[style as keyof typeof STEPS_PER_TURN]
    const [cell, aspect] = COARSEST_CELL[style as keyof typeof COARSEST_CELL]
    const radius = inner + cell * scale / 2
    return inner / radius * Math.max(3, Math.round(2 * Math.PI * radius / (cell * scale * aspect)))
}

/* Host loops until the coarsest pattern moves a whole step. Motion rounds to whole steps, so half a step is enough. */
export const loopsToMove = (ring: RingSpec, pixels: number, host: HostBody): number => {
    // A Disk moves by whole steps in every loop
    if (isDisk(ring)) return 1
    // Streaks this thin fade out, and nothing else in Bands turns
    if (ring.style === 'bands' && ring.scale * COARSEST_CELL.bands[0] * pixels <= 0.6) return 1
    const steps = Math.abs(turnsPerLoop(ring.speed, host)) * stepsPerTurn(ring, host.radius)
    return steps === 0 || steps > 0.5 ? 1 : Math.min(LONG_LOOP, Math.floor(0.5 / steps) + 1)
}

export interface HostBody {
    // From the center to its widest point
    readonly radius: number
    // Per loop, for a ring that matches; signed as in turnsPerLoop
    readonly turns: number
    // Where a Disk starts around a star, in star radii at rest
    readonly rims?: { readonly dust: number, readonly gas: number }
    // Width at rest, as a share of Pixels; absent means 1
    readonly size?: number
    // In a group, whose stars share one loop: that loop over the one the star has alone
    readonly pace?: number
}
export type HostSize = Pick<HostBody, 'radius' | 'rims' | 'size'>
export interface Host extends HostBody {
    // Degrees clockwise
    readonly tilt: number
    readonly pixels: number
    // Degrees the north pole leans toward the viewer
    readonly tip: number
}

// A planet fills its quad, and a rising phase turns it clockwise
export const HOST_RADIUS = 0.5
export const PLANET_BODY: HostBody = { radius: HOST_RADIUS, turns: -1 }

// Widths the body reaches past each rim
export const RIM_PADS = { dust: 0.15 } as const satisfies Partial<Record<StyleId, number>>
const padOf = ({ style, width }: RingSpec): number => width * ((RIM_PADS as Partial<Record<StyleId, number>>)[style] ?? 0)

export const LEAST_ROCK = 0.75
// Pixels of radius, before the shard's taper and shortest axis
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

/* In the host's radii at rest. Heat and the surface set a star's inner rim, and Distance sets a planet's. */
export const diskSpan = ({ distance, width, disk }: DiskRing, { rims }: Pick<HostBody, 'rims'>): { readonly inner: number, readonly outer: number } => {
    const surface = 1 + (rims ? 0 : 2 * distance)
    const gas = disk.look === 'gas'
    const inner = rims ? rims[gas ? 'gas' : 'dust'] : surface * (gas ? 0.9 : 1)
    return { inner, outer: (gas ? surface : inner) + 2 * width }
}
// Half a Disk's height per radius at Thickness 1
export const DISK_STEEPEST = 0.36

export const innerEdge = ({ distance }: RingSpec, { radius }: Pick<Host, 'radius'>): number => radius + distance
export const outerEdge = (ring: RingSpec, host: HostSize & Pick<Host, 'pixels'>): number => isDisk(ring) ? HOST_RADIUS * (host.size ?? 1) * diskSpan(ring, host).outer
    : host.radius + ring.distance + ring.width + padOf(ring) + overhang(ring, host.pixels)

/* A flat sheet keeps enough height to show edge-on */
export const halfHeight = (ring: RingSpec, host: HostSize & Pick<Host, 'pixels'>): number =>
    Math.max(ring.thickness * (isDisk(ring) ? outerEdge(ring, host) * DISK_STEEPEST : ring.width / 2), 0.6 / host.pixels) + overhang(ring, host.pixels)

const RADIAN = Math.PI / 180

export interface Tilt {
    // View-space axes: x right, y up, z toward the viewer. `along` is the ellipse's long axis.
    along: readonly [number, number, number]
    pole: readonly [number, number, number]
}
/* Radians */
export const poseOf = (ring: RingSpec, { tilt, tip }: Pick<Host, 'tilt' | 'tip'>): { readonly turned: number, readonly pitch: number } => ({
    turned: ((ring.equatorial ? 0 : ring.roll) + tilt) * RADIAN,
    pitch: (!ring.equatorial ? ring.pitch : isDisk(ring) ? tip + ring.pitch : tip) * RADIAN,
})
export const tiltOf = (ring: RingSpec, host: Pick<Host, 'tilt' | 'tip'>): Tilt => {
    const { turned, pitch } = poseOf(ring, host)
    const [c, s] = [Math.cos(turned), Math.sin(turned)]
    const [flat, up] = [Math.cos(pitch), Math.sin(pitch)]
    return { along: [c, -s, 0], pole: [s * flat, c * flat, up] }
}

/* Whether two rings draw alike: a locked ring's stored roll and pitch don't count where the lock overrides them */
export const sameRing = (a: RingSpec | null, b: RingSpec | null, { tip }: Partial<Pick<Host, 'tip'>> = {}): boolean => {
    if (a === null || b === null) return a === b
    const drawn = (ring: RingSpec): RingSpec => ring.equatorial ? { ...ring, roll: 0, pitch: isDisk(ring) ? ring.pitch : tip ?? ring.pitch } : ring
    const [left, right] = [drawn(a), drawn(b)]
    return (Object.keys({ ...left, ...right }) as (keyof RingSpec)[]).every((key) =>
        key === 'shift' || (key === 'shape' && !isRocky(left.style) && !isRocky(right.style)) || JSON.stringify(left[key]) === JSON.stringify(right[key]))
}

export const FRAME_MARGIN = 1.06

/* Over any pose, so no drag pushes the ring out of the frame */
export const farthest = (ring: RingSpec, host: HostSize & Pick<Host, 'pixels'>): number =>
    // A Disk's outer rim is rounded
    isDisk(ring) ? outerEdge(ring, host) : Math.hypot(outerEdge(ring, host), halfHeight(ring, host))

/* `limit` is art pixels per side. Hidden rings count, so showing one never cuts it off. */
export const ringsFit = (rings: readonly RingSpec[], pixels: number, limit: number): boolean =>
    rings.every((ring) => ringFrameCells(ring, pixels) <= limit)

/* Art pixels per side. The margins are whole cells, so the planet keeps its grid. */
export const ringFrameCells = (ring: RingSpec, pixels: number, host: HostSize = PLANET_BODY): number => {
    const wanted = 2 * FRAME_MARGIN * farthest(ring, { ...host, pixels }) * pixels
    return pixels + 2 * Math.ceil(Math.max(0, wanted - pixels) / 2)
}

export const defaultRing = (): RingSpec => ({
    style: 'bands', on: true, shadow: true, equatorial: true, distance: 0.22, width: 0.85, thickness: 0, density: 0.6, scale: 0.07,
    detail: 0.5, shape: 0, speed: MATCH_PLANET_SPEED, roll: 0, pitch: 17, seed: 7, colors: PALETTES.sand,
})

/* Deep-Fold's gas giant ring: the same size, tilt, and colors */
export const standingRing = (): RingSpec => ({
    style: 'classic', on: true, shadow: true, equatorial: false, distance: 0.238, width: 0.843, thickness: 0, density: 0.5, scale: 0.0714,
    detail: 0.5, shape: 0, speed: 0.2, roll: 320, pitch: 10, seed: 3, colors: PALETTES.sand,
})

const DEEP_HUE = 285
const STEP_CHROMA = [0.55, 0.85, 1, 0.95, 0.75, 0.55] as const
const STEP_COOLING = [0, 0.05, 0.1, 0.18, 0.27, 0.35] as const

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
    disk: { label: 'Disk', about: 'A flared disk of dust or gas', scaleIs: 'Scale', detailIs: 'Detail' },
}
