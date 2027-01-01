import { STAGE_HEIGHT, atmosphereOf, buddyOf, hostBody, overhangOf, ringsOf, starOn } from '../export/layout'
import { holeCode } from '../tsl/blackHole/code'
import { DEFAULT_PULSAR, pulsarReach } from '../tsl/pulsar/spec'
import { HOST_RADIUS, halfHeight, outerEdge, tiltOf } from '../tsl/ring/spec'
import { groupCells, groupFrame } from '../tsl/group/systems'
import type { PlanetKnobs } from '../tsl/settings'
import type { PlanetValues } from '../tsl/values'

export const DEFAULT_ZOOM = 1
export const MIN_ZOOM_FLOOR = 0.25
export const MAX_ZOOM = 8
export const FIT_STAGE_FILL = 0.85
export const PIXEL_SNAP_TOLERANCE = 0.08
export const BUTTON_ZOOM_STEP = Math.SQRT2
export const ZOOM_EASE_TAU = 0.06
export const GESTURE_WHEEL_COOLDOWN_MS = 100

const WHEEL_LINE_PX = 32
const WHEEL_PAGE_PX = 240
const WHEEL_SENSITIVITY = 0.002
const CTRL_WHEEL_SENSITIVITY = 0.008
const MAX_WHEEL_LOG_STEP = Math.log(2)
const WHEEL_SETTLE_MS = 140
const ZOOM_SETTLE_EPS = 1e-4

export interface StageRect {
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
}

export interface StageScale {
    readonly x: number
    readonly y: number
}

export interface SceneHalfExtents {
    readonly x: number
    readonly y: number
}

export interface StageZoomMetrics {
    readonly extent: number
    readonly baseScale: number
    readonly stageAspect: number
    readonly frameCells: number
    readonly bufferHeight: number
    readonly fitHalf?: SceneHalfExtents
}

/* Flags, since the Fit and default zooms can coincide */
export interface ZoomMode {
    readonly fitZoom: number
    readonly fitted: boolean
    readonly atDefault: boolean
    readonly resting: boolean
    /* The frame moved, not the zoom that was asked for */
    readonly gliding: boolean
}

export interface StageZoomOptions {
    readonly metrics: () => StageZoomMetrics
    readonly reducedMotion: () => boolean
    readonly held?: () => boolean
    readonly onChange: (zoom: number, target: number, bounds: readonly [number, number], mode: ZoomMode) => void
}

export interface StageZoom {
    readonly current: () => number
    readonly target: () => number
    readonly resting: () => boolean
    readonly bounds: () => readonly [number, number]
    readonly fitZoom: () => number
    readonly syncMetrics: () => void
    /* Keeps the picture's size after the default frame changed by `ratio`, then eases to the zoom it had */
    readonly glide: (ratio: number) => void
    readonly wheel: (deltaY: number, deltaMode: number, ctrlKey: boolean) => void
    readonly pinch: (factor: number) => void
    readonly pinchEnd: () => void
    readonly step: (direction: -1 | 1) => void
    readonly fit: () => void
    readonly reset: () => void
    readonly advance: (dt: number) => void
    readonly pause: () => void
    readonly dispose: () => void
}

export const fitTargetZoom = (
    extent: number,
    baseScale: number,
    stageAspect: number,
    stageHeight = STAGE_HEIGHT,
): number => {
    if (!(extent > 0 && baseScale > 0 && stageAspect > 0 && stageHeight > 0)) return DEFAULT_ZOOM
    return (stageHeight * Math.min(1, stageAspect)) / (extent * baseScale)
}

/* Planet widths from the planet's center */
export const visibleSceneHalfExtents = (
    metadata: PlanetValues,
    pixels: number,
    knobs: PlanetKnobs | undefined,
    tiltDegrees = 0,
    layerVisible: (index: number) => boolean = () => true,
    seed: number,
): SceneHalfExtents => {
    if (knobs?.group) {
        const half = Math.max(groupFrame(knobs.group, pixels).span, knobs.rings?.length ? groupCells(knobs.group, knobs.rings, pixels) / Math.max(1, pixels) : 0) / 2
        return { x: half, y: half }
    }
    const overhang = overhangOf(metadata, knobs, seed)
    let layerHalf = metadata.layers.reduce((largest, { node, quadScale }, index) => {
        const past = node === 'Caps' ? overhang : 0
        return layerVisible(index) && (node !== 'Caps' || past > 0) ? Math.max(largest, quadScale / 2 + past) : largest
    }, 0)
    if (layerHalf > 0 && metadata.reachFrame === 'beams') layerHalf = pulsarReach(knobs?.pulsar ?? DEFAULT_PULSAR)
    const on = starOn(metadata, knobs, seed)
    if (on) layerHalf = HOST_RADIUS * on.model.reach(on.star, pixels, (node) => layerVisible(metadata.layers.findIndex((layer) => layer.node === node)))
    const air = atmosphereOf(metadata, knobs)
    const atmosphereHalf = air ? HOST_RADIUS + air : 0
    const baseHalf = Math.max(layerHalf, atmosphereHalf)
    const host = {
        ...hostBody(metadata, pixels, knobs, seed),
        tilt: tiltDegrees,
        pixels: Math.max(1, pixels),
        tip: knobs?.tip ?? 0,
    }
    let x = baseHalf
    let y = baseHalf
    const hole = metadata.reachFrame === 'hole' ? holeCode().holeOf(seed, knobs) : null
    if (hole) {
        const [, disk, , jets] = metadata.layers.map((_, index) => layerVisible(index))
        ;({ x, y } = holeCode().holeHalves({ ...hole, look: disk ? hole.look : null, jetsOn: hole.jetsOn && jets! }, tiltDegrees, knobs?.tip ?? 0))
    }
    for (const ring of ringsOf(metadata, knobs)) {
        const { along, pole } = tiltOf(ring, host)
        const outer = outerEdge(ring, host)
        const half = halfHeight(ring, host)
        const minor = hole?.bend ? holeCode().archOf(hole, outer, pole[2]) : outer * pole[2]
        x = Math.max(x, Math.hypot(outer * along[0], minor * along[1]) + half * Math.abs(pole[0]))
        y = Math.max(y, Math.hypot(outer * along[1], minor * along[0]) + half * Math.abs(pole[1]))
    }
    const buddy = buddyOf(metadata, pixels, knobs, seed)
    if (buddy) {
        x = Math.max(x, (buddy.x + buddy.width) / pixels)
        y = Math.max(y, (buddy.y + buddy.height) / pixels)
    }
    return { x: x || HOST_RADIUS, y: y || HOST_RADIUS }
}

export const fitSceneZoom = (
    halfExtents: SceneHalfExtents,
    baseScale: number,
    stageAspect: number,
    fill = FIT_STAGE_FILL,
    stageHeight = STAGE_HEIGHT,
): number => {
    if (!(halfExtents.x > 0 && halfExtents.y > 0 && baseScale > 0 && stageAspect > 0 && fill > 0 && stageHeight > 0)) {
        return DEFAULT_ZOOM
    }
    const byWidth = (fill * stageHeight * stageAspect) / (2 * halfExtents.x * baseScale)
    const byHeight = (fill * stageHeight) / (2 * halfExtents.y * baseScale)
    return Math.min(byWidth, byHeight)
}

export const devicePxPerTexel = (
    extent: number,
    baseScale: number,
    frameCells: number,
    bufferHeight: number,
    stageHeight = STAGE_HEIGHT,
): number => {
    if (!(extent > 0 && baseScale > 0 && frameCells > 0 && bufferHeight > 0 && stageHeight > 0)) return 0
    return (extent * baseScale / stageHeight) * bufferHeight / frameCells
}

// The ceiling snaps too, so a settle never bounces off the stop.
export const effectiveMaxZoom = (
    maxZoom: number,
    basePxPerTexel: number,
    tolerance = PIXEL_SNAP_TOLERANCE,
): number => {
    if (!(basePxPerTexel > 0)) return maxZoom
    const nearest = Math.round(maxZoom * basePxPerTexel)
    if (nearest < 1) return maxZoom
    const candidate = nearest / basePxPerTexel
    return Math.abs(candidate / maxZoom - 1) <= tolerance ? candidate : maxZoom
}

export const zoomBounds = (
    extent: number,
    baseScale: number,
    stageAspect: number,
    basePxPerTexel = 0,
    stageHeight = STAGE_HEIGHT,
): readonly [number, number] => {
    const min = Math.min(MIN_ZOOM_FLOOR, fitTargetZoom(extent, baseScale, stageAspect, stageHeight))
    const max = effectiveMaxZoom(MAX_ZOOM, basePxPerTexel)
    return [min, Math.max(min, max)]
}

export const clampZoom = (zoom: number, [min, max]: readonly [number, number]): number =>
    Number.isFinite(zoom) ? Math.min(max, Math.max(min, zoom)) : DEFAULT_ZOOM

export const snapZoomToDevicePixels = (
    zoom: number,
    bounds: readonly [number, number],
    basePxPerTexel: number,
    tolerance = PIXEL_SNAP_TOLERANCE,
): number => {
    const clamped = clampZoom(zoom, bounds)
    const [min, max] = bounds
    if (!(basePxPerTexel > 0)) return clamped
    // Never snap upward off the lower stop, which would clip a wide ring.
    if (clamped <= min + 1e-6) return min
    const nearest = Math.round(clamped * basePxPerTexel)
    if (nearest < 1) return clamped
    const candidate = nearest / basePxPerTexel
    if (candidate >= min - 1e-9 && candidate <= max + 1e-9 && Math.abs(candidate / clamped - 1) <= tolerance) {
        return clampZoom(candidate, bounds)
    }
    return clamped
}

export const resnapSettledZoom = (
    anchorZoom: number,
    bounds: readonly [number, number],
    basePxPerTexel: number,
    atDefault: boolean,
    tolerance = PIXEL_SNAP_TOLERANCE,
): number => {
    if (atDefault) return clampZoom(DEFAULT_ZOOM, bounds)
    return snapZoomToDevicePixels(anchorZoom, bounds, basePxPerTexel, tolerance)
}

export const isDuplicateGestureWheel = (
    ctrlKey: boolean,
    gestureActive: boolean,
    eventTimeMs: number,
    lastGestureEndMs: number,
): boolean => ctrlKey && (gestureActive || (eventTimeMs >= lastGestureEndMs && eventTimeMs - lastGestureEndMs < GESTURE_WHEEL_COOLDOWN_MS))

export const wheelZoomFactor = (deltaY: number, deltaMode: number, ctrlKey: boolean): number => {
    if (!Number.isFinite(deltaY) || deltaY === 0) return 1
    const scale = deltaMode === 1 ? WHEEL_LINE_PX : deltaMode === 2 ? WHEEL_PAGE_PX : 1
    const px = deltaY * scale
    // Trackpad pinches arrive as Ctrl+wheel with small pixel deltas
    const sensitivity = ctrlKey && deltaMode === 0 && Math.abs(px) < 50 ? CTRL_WHEEL_SENSITIVITY : WHEEL_SENSITIVITY
    const logStep = Math.max(-MAX_WHEEL_LOG_STEP, Math.min(MAX_WHEEL_LOG_STEP, -px * sensitivity))
    return Math.exp(logStep)
}

export const pinchScale = (startDistance: number, currentDistance: number): number =>
    startDistance > 0 && currentDistance > 0 ? currentDistance / startDistance : 1

export const stepZoom = (current: number, direction: -1 | 1, bounds: readonly [number, number]): number => {
    const factor = direction > 0 ? BUTTON_ZOOM_STEP : 1 / BUTTON_ZOOM_STEP
    const next = clampZoom(current * factor, bounds)
    if (Math.abs(Math.log(next / DEFAULT_ZOOM)) < 0.04) return DEFAULT_ZOOM
    return next
}

export const easeZoom = (current: number, target: number, dt: number, reducedMotion: boolean): number => {
    if (reducedMotion || Math.abs(target - current) / Math.max(target, 1e-6) <= ZOOM_SETTLE_EPS) return target
    if (!(dt > 0)) return current
    const alpha = 1 - Math.exp(-dt / ZOOM_EASE_TAU)
    const next = Math.exp(Math.log(current) + (Math.log(target) - Math.log(current)) * alpha)
    return Math.abs(target - next) / Math.max(target, 1e-6) <= ZOOM_SETTLE_EPS ? target : next
}

export const formatZoom = (zoom: number): string => `${Math.max(1, Math.round(zoom * 100))}%`

/* CSS px per planet width; the axes differ while a throttled resize stretches the canvas. */
export const planetScaleOnStage = (
    rect: Pick<StageRect, 'width' | 'height'>,
    baseScale: number,
    zoom: number,
    renderedAspect: number,
    stageHeight = STAGE_HEIGHT,
): StageScale => {
    if (!(rect.width > 0 && rect.height > 0 && baseScale > 0 && zoom > 0 && renderedAspect > 0 && stageHeight > 0)) {
        return { x: 0, y: 0 }
    }
    const world = baseScale * zoom
    return {
        x: (rect.width / (stageHeight * renderedAspect)) * world,
        y: (rect.height / stageHeight) * world,
    }
}

/* Y down, one planet width per UV unit */
export const pointerToBodyUv = (
    clientX: number,
    clientY: number,
    rect: StageRect,
    scale: StageScale,
): { x: number, y: number } | null => {
    if (!(rect.width > 0 && rect.height > 0 && scale.x > 0 && scale.y > 0)) return null
    return {
        x: (clientX - (rect.left + rect.width / 2)) / scale.x + 0.5,
        y: (clientY - (rect.top + rect.height / 2)) / scale.y + 0.5,
    }
}

export const isOnPlanetDisc = (uv: { readonly x: number, readonly y: number }): boolean =>
    Math.hypot(uv.x - 0.5, uv.y - 0.5) <= 0.5

export const clampBodyLocalToStage = (
    position: readonly [number, number],
    rect: Pick<StageRect, 'width' | 'height'>,
    scale: StageScale,
    axis?: 0 | 1,
): [number, number] => {
    if (!(rect.width > 0 && rect.height > 0 && scale.x > 0 && scale.y > 0)) return [position[0], position[1]]
    const half: readonly [number, number] = [rect.width / 2 / scale.x, rect.height / 2 / scale.y]
    return [
        axis === undefined || axis === 0 ? Math.min(half[0], Math.max(-half[0], position[0])) : position[0],
        axis === undefined || axis === 1 ? Math.min(half[1], Math.max(-half[1], position[1])) : position[1],
    ]
}

export const createStageZoom = (options: StageZoomOptions): StageZoom => {
    let current = DEFAULT_ZOOM
    let target = DEFAULT_ZOOM
    // Pre-snap, so repeated re-snaps don't drift
    let anchor = DEFAULT_ZOOM
    let bounds: readonly [number, number] = [MIN_ZOOM_FLOOR, MAX_ZOOM]
    let fitZoom = DEFAULT_ZOOM
    let basePx = 0
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    let pinching = false
    let atDefault = true
    let atFit = false
    let gliding = false

    const clearSettle = (): void => {
        if (settleTimer === null) return
        clearTimeout(settleTimer)
        settleTimer = null
    }

    const settledTarget = (): number => atFit ? fitZoom : resnapSettledZoom(anchor, bounds, basePx, atDefault)

    const resting = (): boolean => current === target && settleTimer === null && !pinching

    const notify = (): void => {
        if (current === target) gliding = false
        options.onChange(current, target, bounds, { fitZoom, fitted: atFit, atDefault, resting: resting(), gliding })
    }

    const settle = (): void => {
        clearSettle()
        pinching = false
        target = settledTarget()
        if (options.reducedMotion()) current = target
        notify()
    }

    const scheduleSettle = (): void => {
        clearSettle()
        settleTimer = setTimeout(settle, WHEEL_SETTLE_MS)
    }

    return {
        current: () => current,
        target: () => target,
        resting,
        bounds: () => bounds,
        fitZoom: () => fitZoom,
        syncMetrics: () => {
            const { extent, baseScale, stageAspect, frameCells, bufferHeight, fitHalf } = options.metrics()
            basePx = devicePxPerTexel(extent, baseScale, frameCells, bufferHeight)
            bounds = zoomBounds(extent, baseScale, stageAspect, basePx)
            fitZoom = clampZoom(
                fitHalf ? fitSceneZoom(fitHalf, baseScale, stageAspect) : fitTargetZoom(extent, baseScale, stageAspect),
                bounds,
            )
            anchor = atFit ? fitZoom : clampZoom(anchor, bounds)
            if (settleTimer === null && !pinching) {
                const settledVisually = current === target
                target = settledTarget()
                current = settledVisually || options.reducedMotion() ? target : clampZoom(current, bounds)
            } else {
                target = clampZoom(target, bounds)
                current = clampZoom(current, bounds)
            }
            notify()
        },
        glide: (ratio) => {
            if (options.reducedMotion() || !(Number.isFinite(ratio) && ratio > 0) || ratio === 1) return
            gliding = current === target || gliding
            current *= ratio
            notify()
        },
        wheel: (deltaY, deltaMode, ctrlKey) => {
            const factor = wheelZoomFactor(deltaY, deltaMode, ctrlKey)
            if (factor === 1) return
            pinching = gliding = false
            atDefault = false
            atFit = false
            anchor = clampZoom(target * factor, bounds)
            target = anchor
            if (options.reducedMotion()) current = target
            scheduleSettle()
            notify()
        },
        pinch: (factor) => {
            if (!(Number.isFinite(factor) && factor > 0) || factor === 1) return
            clearSettle()
            pinching = true
            atDefault = false
            atFit = false
            anchor = clampZoom(target * factor, bounds)
            target = anchor
            current = anchor
            notify()
        },
        pinchEnd: () => {
            settle()
        },
        step: (direction) => {
            clearSettle()
            pinching = false
            const raw = stepZoom(target, direction, bounds)
            atDefault = raw === DEFAULT_ZOOM
            atFit = false
            anchor = raw
            target = resnapSettledZoom(anchor, bounds, basePx, atDefault)
            if (options.reducedMotion()) current = target
            notify()
        },
        fit: () => {
            clearSettle()
            pinching = false
            atDefault = false
            atFit = true
            anchor = fitZoom
            target = fitZoom
            if (options.reducedMotion()) current = target
            notify()
        },
        reset: () => {
            clearSettle()
            pinching = false
            atDefault = true
            atFit = false
            anchor = clampZoom(DEFAULT_ZOOM, bounds)
            target = anchor
            if (options.reducedMotion()) current = target
            notify()
        },
        advance: (dt) => {
            if (current === target || options.held?.()) return
            const next = easeZoom(current, target, dt, options.reducedMotion())
            if (next === current) return
            current = next
            notify()
        },
        pause: () => {
            const pendingSettle = settleTimer !== null || pinching
            clearSettle()
            pinching = false
            if (pendingSettle) target = settledTarget()
            if (current === target && !pendingSettle) return
            current = target
            notify()
        },
        dispose: () => {
            clearSettle()
        },
    }
}
