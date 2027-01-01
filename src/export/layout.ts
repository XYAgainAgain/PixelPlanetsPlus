import { seededAsh } from '../tsl/ashSpec'
import { airOverhang, atmosphereActive } from '../tsl/atmosphereSpec'
import { floraOf, sproutReach } from '../tsl/planets/fungalSpec'
import { holeCode } from '../tsl/blackHole/code'
import { DEFAULT_PULSAR, pulsarReach } from '../tsl/pulsar/spec'
import { FRAME_MARGIN, HOST_RADIUS, PLANET_BODY, farthest, isDisk, isRocky, outerEdge, ringFrameCells, type HostBody, type RingSpec } from '../tsl/ring/spec'
import { NO_BUDDY, buddyRoom, placeBuddy, type BuddyPlace } from '../tsl/star/buddy'
import { groupCells, groupFrame } from '../tsl/group/systems'
import { modelOf } from '../tsl/star/family'
import { cellsFor } from '../tsl/star/frame'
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

/* Snaps to the 4-decimal link grid, inside `limit` and the links' range. */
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

/* Includes hidden rings, so toggling one never moves the planet. */
export const ringsOf = (metadata: PlanetValues, knobs: PlanetKnobs | undefined): readonly RingSpec[] =>
    metadata.ringHost === true ? knobs?.rings ?? [] : []

export const starOn = ({ starType }: PlanetValues, knobs: PlanetKnobs | undefined, seed: number) => {
    if (!starType) return null
    const model = modelOf(starType)
    return { model, star: model.rest(seed, model.choiceOf(knobs)) }
}

export const hostBody = (metadata: PlanetValues, pixels: number, knobs: PlanetKnobs | undefined, seed: number): HostBody => {
    const on = starOn(metadata, knobs, seed)
    return on ? on.model.body(on.star, pixels) : metadata.reachFrame === 'hole' ? holeCode().holeBody(holeCode().holeOf(seed, knobs)) : PLANET_BODY
}

// Planet widths, before whole-cell rounding
const ringSpan = (ring: RingSpec, pixels: number): number =>
    2 * FRAME_MARGIN * (isRocky(ring.style) || isDisk(ring)
        ? farthest(ring, { radius: HOST_RADIUS, pixels })
        : Math.hypot(outerEdge(ring, { radius: HOST_RADIUS, pixels }), ring.thickness * ring.width / 2))

const typeOf = (metadata: PlanetValues): PlanetTypeId | undefined =>
    (Object.keys(PLANETS) as PlanetTypeId[]).find((type) => PLANETS[type] === metadata)

/* Planet widths past the disc */
export const atmosphereOf = (metadata: PlanetValues, knobs: PlanetKnobs | undefined): number => {
    const type = typeOf(metadata)
    return type !== undefined && atmosphereActive(type, knobs) ? airOverhang(type) : 0
}

/* Planet widths past the largest layer's quad */
export const overhangOf = (metadata: PlanetValues, knobs: PlanetKnobs | undefined, seed: number): number =>
    metadata === PLANETS.fungal ? sproutReach(floraOf(seed, knobs), { ...seededAsh('fungal', seed), ...knobs?.ash }) : metadata.frameOverhang ?? 0

/* `span` in planet widths, result in world units */
const scaleFor = (metadata: PlanetValues, stageAspect: number, span: number): number => {
    const displayScale = metadata.guiZoom === 2.5 ? 1.5 : metadata.guiZoom === 2 ? 1.25 : 1
    const requestedScale = displayScale / metadata.relativeScale
    return Math.min(requestedScale, STAGE_HEIGHT / span) * Math.min(1, stageAspect)
}

// The fewest Pixels
const SMALLEST = 12
// Fine enough that no star of a group is wider than it asks
const FINE = 1024
/* The default `pixels` gives a conservative ring fit. */
export const framingScale = (metadata: PlanetValues, stageAspect: number, knobs: PlanetKnobs | undefined, pixels = SMALLEST, seed: number): number => {
    const air = atmosphereOf(metadata, knobs)
    const atmoSpan = air ? 1 + 2 * air : 0
    return scaleFor(metadata, stageAspect, metadata.reachFrame === 'beams' ? 2 * reach(knobs) : metadata.starType ? bodyFrameExtent(metadata, pixels, knobs, seed)
        : Math.max(Math.max(...metadata.layers.map((layer) => layer.quadScale)) + 2 * (metadata.frameOverhang ?? 0), atmoSpan, ...ringsOf(metadata, knobs).map((ring) => ringSpan(ring, pixels))))
}

export const stageShare = (metadata: PlanetValues, stageAspect: number, knobs: PlanetKnobs | undefined, pixels: number | undefined, seed: number): number =>
    framingScale(metadata, stageAspect, knobs, pixels, seed) / STAGE_HEIGHT

/* Widths of the widest star that the stage frames */
export const starSpan = (knobs: PlanetKnobs | undefined): number => knobs?.group ? groupFrame(knobs.group, FINE).span : 1
/* World units, without rings or corona, which spread outward instead of shrinking the body */
export const liveFramingScale = (metadata: PlanetValues, stageAspect: number, knobs: PlanetKnobs | undefined, seed: number): number =>
    metadata.starType ? scaleFor(metadata, stageAspect, starSpan(knobs))
        : framingScale(metadata, stageAspect, knobs ? { ...knobs, rings: undefined } : undefined, undefined, seed)

/* Steps of 16 cells, so a wider frame never shifts the star's dither */
export const widenFrame = (cells: number, wanted: number): number => cells + 16 * Math.max(0, Math.ceil((wanted - cells) / 16))

export const buddyOf = (metadata: PlanetValues, pixels: number, knobs: PlanetKnobs | undefined, seed: number): BuddyPlace | null => {
    const { on, pick } = knobs?.buddy ?? NO_BUDDY
    const worn = on && !knobs?.group ? starOn(metadata, knobs, seed) : null
    if (!worn) return null
    const { model, star } = worn
    const { size = 1 } = model.body(star, pixels)
    return placeBuddy(pick, model.radius(star, model.choiceOf(knobs)), size * pixels, bodyFrameCells(metadata, pixels, { ...knobs!, buddy: undefined }, seed) / 2, pixels)
}

/* Art pixels a side, with a spare cell for pixelize's floor */
export const bodyFrameCells = (metadata: PlanetValues, pixels: number, knobs: PlanetKnobs | undefined, seed: number): number => {
    if (knobs?.group) return knobs.rings?.length ? groupCells(knobs.group, knobs.rings, pixels) : groupFrame(knobs.group, pixels).cells
    const on = starOn(metadata, knobs, seed)
    if (on) {
        const [host, rings] = [on.model.body(on.star, pixels), ringsOf(metadata, knobs)]
        const cells = cellsFor(Math.max(on.model.reach(on.star, pixels), ...rings.filter(isDisk).map((disk) => outerEdge(disk, { ...host, pixels }) / HOST_RADIUS)), pixels)
        const widest = Math.max(cells, ...rings.filter((ring) => !isDisk(ring)).map((ring) => ringFrameCells(ring, pixels, host)))
        const framed = widenFrame(cells, widest)
        const buddy = knobs?.buddy?.exported ? buddyOf(metadata, pixels, knobs, seed) : null
        return buddy ? widenFrame(framed, 2 * buddyRoom(buddy, true)) : framed
    }
    // Even count, so the pulsar sits between the two middle cells
    if (metadata.reachFrame === 'beams') return 2 * Math.ceil(pixels * reach(knobs))
    // A cell to spare on each side, for lines that are at least a cell wide
    if (metadata.reachFrame === 'hole') {
        const [host, hole] = [hostBody(metadata, pixels, knobs, seed), holeCode().holeOf(seed, knobs)]
        return 2 * Math.ceil(Math.max(pixels * holeCode().holeReach(hole) + 1, ...ringsOf(metadata, knobs).map((ring) => Math.max(ringFrameCells(ring, pixels, host) / 2, pixels * holeCode().bentEdge(hole, ring, { ...host, pixels }) + 1))))
    }
    const largest = Math.max(...metadata.layers.map((layer) => layer.quadScale))
    const overhang = overhangOf(metadata, knobs, seed)
    const margin = overhang ? Math.ceil(overhang * pixels) + 1 : 0
    const air = atmosphereOf(metadata, knobs)
    const atmoCells = air ? Math.round(pixels) + 2 * (Math.ceil(air * pixels) + 1) : 0
    const rings = ringsOf(metadata, knobs)
    return Math.max(1, Math.round(pixels * largest) + 2 * margin, atmoCells, ...rings.map((ring) => ringFrameCells(ring, pixels)))
}

export const bodyFrameExtent = (metadata: PlanetValues, pixels: number, knobs: PlanetKnobs | undefined, seed: number): number =>
    bodyFrameCells(metadata, pixels, knobs, seed) / Math.max(1, pixels)

export const canonicalFrameSize = (celestialType: PlanetTypeId, pixels: number, knobs: PlanetKnobs | undefined, seed: number): number =>
    bodyFrameCells(PLANETS[celestialType], pixels, knobs, seed)

export const bodyFrameSize = (celestialType: PlanetTypeId, pixels: number, scale: ExportScale, knobs: PlanetKnobs | undefined, seed: number): number =>
    canonicalFrameSize(celestialType, pixels, knobs, seed) * scale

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
export function alphaBounds(pixels: ArrayLike<number>, width: number, height: number, stride = width): ArtBox | null {
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (pixels[(y * stride + x) * 4 + 3] === 0) continue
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

/* `center` places the visible art, not the frame, so a canvas sized to the art box has no margin. */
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

/* Centers the move in the rounding window, so a 4-decimal center lands on the same pixel below 10,000 px. */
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
