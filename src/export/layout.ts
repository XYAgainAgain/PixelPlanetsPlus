import { ATMOSPHERE_OVERHANG, atmosphereActive } from '../tsl/atmosphereSpec'
import { DEFAULT_PULSAR, pulsarReach } from '../tsl/pulsar/spec'
import { FRAME_MARGIN, HOST_RADIUS, farthest, isRocky, outerEdge, ringFrameCells, type RingSpec } from '../tsl/ring/spec'
import { SCENE_RANGES, type PlanetKnobs } from '../tsl/settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../tsl/values'
import type { ExportScale, Vec2 } from './types'

export interface SpritesheetRect {
    index: number
    x: number
    y: number
    width: number
    height: number
}

export interface SpritesheetGrid {
    columns: number
    rows: number
    width: number
    height: number
    frames: readonly SpritesheetRect[]
}

/* Snaps to the 4-decimal link grid, still inside `limit` and the range links carry. */
export const snapLight = (light: readonly [number, number], limit = Infinity): [number, number] => {
    const [low, high] = SCENE_RANGES.lightPosition
    const scale = Math.min(1, limit / Math.hypot(light[0], light[1]))
    const axis = (value: number): number => Math.round(Math.min(high, Math.max(low, value * scale)) * 1e4)
    let x = axis(light[0])
    let y = axis(light[1])
    while (Math.hypot(x, y) > limit * 1e4) {
        if (Math.abs(x) >= Math.abs(y)) x -= Math.sign(x)
        else y -= Math.sign(y)
    }
    return [x / 1e4, y / 1e4]
}

export const bodyLocalToLightUv = (local: readonly [number, number]): [number, number] =>
    [local[0] + 0.5, local[1] + 0.5]

export const lightUvToBodyLocal = (uv: readonly [number, number]): [number, number] =>
    [uv[0] - 0.5, uv[1] - 0.5]

/* Clockwise on screen as degrees grow. */
export const tiltRadians = (degrees: number): number => -degrees * Math.PI / 180

// World units at the planet's distance, 75° camera
export const STAGE_HEIGHT = 2 * Math.tan((75 * Math.PI) / 360)

const reach = (knobs: PlanetKnobs | undefined): number => pulsarReach(knobs?.pulsar ?? DEFAULT_PULSAR)

/* A host's ring, shown or hidden; the frame holds it either way, so showing it never moves the planet. */
export const ringOf = (metadata: PlanetValues, knobs: PlanetKnobs | undefined): RingSpec | null =>
    metadata.ringHost === true ? knobs?.ring ?? null : null

// Planet widths across the ring's frame, before whole-cell rounding
const ringSpan = (ring: RingSpec, pixels: number): number =>
    2 * FRAME_MARGIN * (isRocky(ring.style)
        ? farthest(ring, { radius: HOST_RADIUS, pixels })
        : Math.hypot(outerEdge(ring, { radius: HOST_RADIUS, pixels }), ring.thickness * ring.width / 2))

const typeOf = (metadata: PlanetValues): PlanetTypeId | undefined =>
    (Object.keys(PLANETS) as PlanetTypeId[]).find((type) => PLANETS[type] === metadata)

export const atmosphereOf = (metadata: PlanetValues, knobs: PlanetKnobs | undefined): boolean => {
    const type = typeOf(metadata)
    return type !== undefined && atmosphereActive(type, knobs)
}

/* Callers without a pixel grid use the smallest link grid for a conservative ring fit. */
export const framingScale = (metadata: PlanetValues, stageAspect: number, knobs?: PlanetKnobs, pixels = 12): number => {
    const displayScale = metadata.guiZoom === 2.5 ? 1.5 : metadata.guiZoom === 2 ? 1.25 : 1
    const requestedScale = displayScale / metadata.relativeScale
    const ring = ringOf(metadata, knobs)
    const atmoSpan = atmosphereOf(metadata, knobs) ? 1 + 2 * ATMOSPHERE_OVERHANG : 0
    const largestLayer = metadata.reachFrame ? 2 * reach(knobs)
        : Math.max(Math.max(...metadata.layers.map((layer) => layer.quadScale)) + 2 * (metadata.frameOverhang ?? 0), atmoSpan, ring ? ringSpan(ring, pixels) : 0)
    return Math.min(requestedScale, STAGE_HEIGHT / largestLayer) * Math.min(1, stageAspect)
}

export const stageShare = (metadata: PlanetValues, stageAspect: number, knobs?: PlanetKnobs, pixels?: number): number =>
    framingScale(metadata, stageAspect, knobs, pixels) / STAGE_HEIGHT

/* World units for the live view: frames the body as ringless so Orbit rings spread outward instead of shrinking it. */
export const liveFramingScale = (metadata: PlanetValues, stageAspect: number, knobs?: PlanetKnobs): number =>
    framingScale(metadata, stageAspect, knobs ? { ...knobs, ring: undefined } : undefined)

/* Square frame in art pixels: the largest layer's quad plus overhang, with one extra cell for pixelize's floor. */
export const bodyFrameCells = (metadata: PlanetValues, pixels: number, knobs?: PlanetKnobs): number => {
    // Even count, so the star sits between the two middle cells
    if (metadata.reachFrame) return 2 * Math.ceil(pixels * reach(knobs))
    const largest = Math.max(...metadata.layers.map((layer) => layer.quadScale))
    const margin = metadata.frameOverhang ? Math.ceil(metadata.frameOverhang * pixels) + 1 : 0
    const atmoCells = atmosphereOf(metadata, knobs) ? Math.round(pixels) + 2 * (Math.ceil(ATMOSPHERE_OVERHANG * pixels) + 1) : 0
    const ring = ringOf(metadata, knobs)
    return Math.max(1, Math.round(pixels * largest) + 2 * margin, atmoCells, ring ? ringFrameCells(ring, pixels) : 0)
}

export const bodyFrameExtent = (metadata: PlanetValues, pixels: number, knobs?: PlanetKnobs): number =>
    bodyFrameCells(metadata, pixels, knobs) / Math.max(1, pixels)

/* Rendered before any zoom: one texel per art pixel, as in the live view. */
export const canonicalFrameSize = (celestialType: PlanetTypeId, pixels: number, knobs?: PlanetKnobs): number =>
    bodyFrameCells(PLANETS[celestialType], pixels, knobs)

export const bodyFrameSize = (celestialType: PlanetTypeId, pixels: number, scale: ExportScale, knobs?: PlanetKnobs): number =>
    canonicalFrameSize(celestialType, pixels, knobs) * scale

export function createSpritesheetGrid(
    frameCount: number,
    columns: number,
    cellWidth: number,
    cellHeight: number,
    margin: number,
): SpritesheetGrid {
    assertPositiveInteger('frameCount', frameCount)
    assertPositiveInteger('columns', columns)
    assertPositiveInteger('cellWidth', cellWidth)
    assertPositiveInteger('cellHeight', cellHeight)
    assertNonNegativeInteger('margin', margin)

    const rows = Math.ceil(frameCount / columns)
    // Margin is both the outer gutter and the gap between cells
    const width = columns * cellWidth + (columns + 1) * margin
    const height = rows * cellHeight + (rows + 1) * margin
    const frames = Array.from({ length: frameCount }, (_, index): SpritesheetRect => {
        const column = index % columns
        const row = Math.floor(index / columns)
        return {
            index,
            x: margin + column * (cellWidth + margin),
            y: margin + row * (cellHeight + margin),
            width: cellWidth,
            height: cellHeight,
        }
    })

    return { columns, rows, width, height, frames }
}

// Canonical frame texels
export interface ArtBox {
    x: number
    y: number
    width: number
    height: number
}

// Whole canvas pixels
export interface BodyPlacement {
    left: number
    top: number
    size: number
    art: ArtBox
}

/* Deep-Fold's quantize samples texel corners, so a disc fills texels 1…N−1: the art sits half a texel right and down of center. */
export function alphaBounds(pixels: ArrayLike<number>, width: number, height: number): ArtBox | null {
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (pixels[(y * width + x) * 4 + 3] === 0) continue
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
        }
    }
    return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

// Half-integers round down, so a spare pixel lands on the right or bottom margin.
const roundHalfDown = (value: number): number => Math.ceil(value - 0.5 - 1e-9)

/* The center places the visible art's center, not the frame's, so a canvas sized to the art box has no margin. */
export function placeBody(
    center: Vec2,
    canvasWidth: number,
    canvasHeight: number,
    frameCells: number,
    scale: number,
    art: ArtBox | null,
): BodyPlacement {
    assertCanvasDimensions(canvasWidth, canvasHeight)
    assertPositiveInteger('frameCells', frameCells)
    assertPositiveInteger('scale', scale)
    const box = art ?? { x: 0, y: 0, width: frameCells, height: frameCells }
    const artLeft = roundHalfDown(center[0] * canvasWidth - box.width * scale / 2)
    const artTop = roundHalfDown(center[1] * canvasHeight - box.height * scale / 2)
    return { left: artLeft - box.x * scale, top: artTop - box.y * scale, size: frameCells * scale, art: box }
}

export function fitCanvasToArt(frameCells: number, scale: number, art: ArtBox | null): { width: number, height: number } {
    const box = art ?? { x: 0, y: 0, width: frameCells, height: frameCells }
    return { width: box.width * scale, height: box.height * scale }
}

/* Moves the art by whole canvas pixels, centered in its rounding window, so a 4-decimal center lands on the same pixel below 10,000 px (exports cap at 8192). */
export function nudgeNormalizedCenter(
    center: Vec2, canvasWidth: number, canvasHeight: number, deltaX: number, deltaY: number, artSpan: Vec2,
): Vec2 {
    assertCanvasDimensions(canvasWidth, canvasHeight)
    assertFinite('deltaX', deltaX)
    assertFinite('deltaY', deltaY)
    const axis = (value: number, size: number, span: number, delta: number): number =>
        delta === 0 ? value : (roundHalfDown(value * size - span / 2) + span / 2 + delta) / size
    return [axis(center[0], canvasWidth, artSpan[0], deltaX), axis(center[1], canvasHeight, artSpan[1], deltaY)]
}

function assertCanvasDimensions(canvasWidth: number, canvasHeight: number): void {
    assertPositiveInteger('canvasWidth', canvasWidth)
    assertPositiveInteger('canvasHeight', canvasHeight)
}

function assertFinite(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be finite`)
    }
}

function assertPositiveInteger(name: string, value: number): void {
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new RangeError(`${name} must be a positive integer`)
    }
}

function assertNonNegativeInteger(name: string, value: number): void {
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError(`${name} must be a non-negative integer`)
    }
}
