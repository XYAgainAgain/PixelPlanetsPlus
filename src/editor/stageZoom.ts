import { STAGE_HEIGHT, atmosphereOf, ringOf } from '../export/layout'
import { ATMOSPHERE_OVERHANG } from '../tsl/atmosphereSpec'
import { DEFAULT_PULSAR, pulsarReach } from '../tsl/pulsar/spec'
import { HOST_RADIUS, halfHeight, outerEdge, tiltOf } from '../tsl/ring/spec'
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

/* Fit and Reset follow the mode, not the zoom value, since the two zooms can coincide (a Black Hole's do). */
export interface ZoomMode {
    readonly fitZoom: number
    readonly fitted: boolean
    readonly atDefault: boolean
    /* False while an ease, a wheel settle, or a pinch is pending. */
    readonly resting: boolean
}

export interface StageZoomOptions {
    readonly metrics: () => StageZoomMetrics
    readonly reducedMotion: () => boolean
    readonly onChange: (zoom: number, target: number, bounds: readonly [number, number], mode: ZoomMode) => void
}

export interface StageZoom {
    readonly current: () => number
    readonly target: () => number
    readonly resting: () => boolean
    readonly bounds: () => readonly [number, number]
    readonly fitZoom: () => number
    readonly syncMetrics: () => void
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

/* On-screen half-width and half-height of the visible scene around the planet's center, in planet widths. */
export const visibleSceneHalfExtents = (
    metadata: PlanetValues,
    pixels: number,
    knobs?: PlanetKnobs,
    tiltDegrees = 0,
    layerVisible: (index: number) => boolean = () => true,
): SceneHalfExtents => {
    let layerHalf = metadata.layers.reduce(
        (largest, layer, index) => layerVisible(index) ? Math.max(largest, layer.quadScale / 2) : largest,
        0,
    )
    if (layerHalf > 0) {
        layerHalf = metadata.reachFrame
            ? pulsarReach(knobs?.pulsar ?? DEFAULT_PULSAR)
            : layerHalf + (metadata.frameOverhang ?? 0)
    }
    const atmosphereHalf = atmosphereOf(metadata, knobs) ? HOST_RADIUS + ATMOSPHERE_OVERHANG : 0
    const baseHalf = Math.max(layerHalf, atmosphereHalf)
    const ring = ringOf(metadata, knobs)
    if (!ring || !ring.on) {
        const half = baseHalf || HOST_RADIUS
        return { x: half, y: half }
    }
    const host = {
        radius: HOST_RADIUS,
        tilt: tiltDegrees,
        pixels: Math.max(1, pixels),
        tip: knobs?.tip ?? 0,
    }
    const { along, pole } = tiltOf(ring, host)
    const outer = outerEdge(ring, host)
    const half = halfHeight(ring, host)
    // cross(pole, along) projects the ring's minor axis into screen XY since along[2] is 0.
    const ringX = outer * Math.hypot(along[0], -pole[2] * along[1]) + half * Math.abs(pole[0])
    const ringY = outer * Math.hypot(along[1], pole[2] * along[0]) + half * Math.abs(pole[1])
    return {
        x: Math.max(baseHalf, ringX),
        y: Math.max(baseHalf, ringY),
    }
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

// Snap the upper ceiling itself when an integer texel scale sits near MAX_ZOOM, avoiding rubber-band bounces at the stop.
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
    // Trackpad pinches arrive as ctrl+wheel with small pixel deltas; Ctrl+mouse-wheel uses large deltas.
    const sensitivity = ctrlKey && deltaMode === 0 && Math.abs(px) < 50 ? CTRL_WHEEL_SENSITIVITY : WHEEL_SENSITIVITY
    const logStep = Math.max(-MAX_WHEEL_LOG_STEP, Math.min(MAX_WHEEL_LOG_STEP, -px * sensitivity))
    return Math.exp(logStep)
}

export const pinchScale = (startDistance: number, currentDistance: number): number =>
    startDistance > 0 && currentDistance > 0 ? currentDistance / startDistance : 1

export const stepZoom = (current: number, direction: -1 | 1, bounds: readonly [number, number]): number => {
    const factor = direction > 0 ? BUTTON_ZOOM_STEP : 1 / BUTTON_ZOOM_STEP
    const next = clampZoom(current * factor, bounds)
    // Snap back to exact default when a button step lands right beside it.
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

/* CSS px per planet body width on each axis; splits when a throttled resize stretches the canvas. */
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

/* Screen point (y down) to planet-quad UV, where (0.5, 0.5) is the planet's center and 1 is one planet width. */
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

/* Clamps a body-local point to the visible stage, on both axes or only `axis`. */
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
    // Pre-snap zoom so repeated resizes or Pixels edits re-snap without cumulative drift.
    let anchor = DEFAULT_ZOOM
    let bounds: readonly [number, number] = [MIN_ZOOM_FLOOR, MAX_ZOOM]
    let fitZoom = DEFAULT_ZOOM
    let basePx = 0
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    let pinching = false
    let atDefault = true
    let atFit = false

    const clearSettle = (): void => {
        if (settleTimer === null) return
        clearTimeout(settleTimer)
        settleTimer = null
    }

    const settledTarget = (): number => atFit ? fitZoom : resnapSettledZoom(anchor, bounds, basePx, atDefault)

    const resting = (): boolean => current === target && settleTimer === null && !pinching

    const notify = (): void => {
        options.onChange(current, target, bounds, { fitZoom, fitted: atFit, atDefault, resting: resting() })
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
        wheel: (deltaY, deltaMode, ctrlKey) => {
            const factor = wheelZoomFactor(deltaY, deltaMode, ctrlKey)
            if (factor === 1) return
            pinching = false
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
            if (current === target) return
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
