import { describe, expect, it } from 'vitest'
import { STAGE_HEIGHT, bodyFrameCells, bodyFrameExtent, framingScale, liveFramingScale } from '../export/layout'
import { ATMOSPHERE_OVERHANG } from '../tsl/atmosphereSpec'
import { HOST_RADIUS, defaultRing, standingRing } from '../tsl/ring/spec'
import { DEFAULT_KNOBS, RING_LIMITS, type PlanetKnobs } from '../tsl/settings'
import type { PlanetRuntime } from '../tsl/registry'
import { PLANETS } from '../tsl/values'
import { TOUCH_GRACE_MS, setupStageGestures, touchDragReady, type StageGestureHost } from './stageGestures'
import {
    DEFAULT_ZOOM,
    FIT_STAGE_FILL,
    MAX_ZOOM,
    MIN_ZOOM_FLOOR,
    clampBodyLocalToStage,
    clampZoom,
    createStageZoom,
    devicePxPerTexel,
    easeZoom,
    effectiveMaxZoom,
    fitSceneZoom,
    fitTargetZoom,
    formatZoom,
    isDuplicateGestureWheel,
    isOnPlanetDisc,
    pinchScale,
    planetScaleOnStage,
    pointerToBodyUv,
    resnapSettledZoom,
    snapZoomToDevicePixels,
    stepZoom,
    visibleSceneHalfExtents,
    wheelZoomFactor,
    zoomBounds,
} from './stageZoom'

const stage = (uvScale = 1, canDrag = () => true) => {
    let scale = uvScale
    const handlers = new Map<string, (event: PointerEvent) => void>()
    const captured = new Set<number>()
    const calls = {
        turns: 0,
        phaseDelta: 0,
        lights: 0,
        commits: 0,
        spins: 0,
        dragged: [] as (number | null)[],
        poses: [] as { tilt: number, tip: number }[],
        pinchFactors: [] as number[],
        pinchEnds: 0,
    }
    const planet = { lights: {}, phaseRate: 0.01, phasePerQuad: () => 1, phasePerTurn: () => 2, spinPhase: (...[, , , , spin]: number[]) => -spin / 180, dragPhase: (from: { x: number }, to: { x: number }) => to.x - from.x } as unknown as PlanetRuntime
    const host: StageGestureHost = {
        stack: {
            addEventListener: (type: string, handler: (event: PointerEvent) => void) => { handlers.set(type, handler) },
            setPointerCapture: (id: number) => { captured.add(id) },
            releasePointerCapture: (id: number) => { captured.delete(id) },
            hasPointerCapture: (id: number) => captured.has(id),
        } as unknown as StageGestureHost['stack'],
        planet: () => planet,
        uvAt: ({ clientX, clientY }) => ({ x: clientX / scale, y: clientY / scale }),
        canDrag,
        pose: () => ({ tilt: 0, tip: 0 }),
        poseHeld: () => false,
        tipLimits: () => [-60, 60],
        turnPhase: (delta) => { calls.turns += 1; calls.phaseDelta += delta },
        turnSolid: () => {},
        setPose: (pose) => { calls.poses.push(pose) },
        spun: () => { calls.spins += 1 },
        rest: () => {},
        pickLight: () => 7,
        moveLight: () => { calls.lights += 1 },
        showDragged: (id) => { calls.dragged.push(id) },
        commit: () => { calls.commits += 1 },
        pinchZoom: (factor) => { calls.pinchFactors.push(factor) },
        pinchEnd: () => { calls.pinchEnds += 1 },
    }
    const gestures = setupStageGestures(host)
    const fire = (type: string, x: number, y: number, ms: number, button = 0): void => {
        handlers.get(type)!({ pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, timeStamp: ms, button, buttons: 1 << button } as PointerEvent)
    }
    const touch = (type: string, id: number, x: number, y: number, ms: number): void => {
        handlers.get(type)!({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y, timeStamp: ms, button: 0, buttons: type === 'pointerup' ? 0 : 1 } as PointerEvent)
    }
    const setScale = (next: number): void => { scale = next }
    return { gestures, fire, touch, calls, captured, setScale }
}

describe('stage gestures', () => {
    it('ignores the rest of a canceled spin drag', () => {
        const { gestures, fire, calls, captured } = stage()
        fire('pointerdown', 0.5, 0.5, 0)
        fire('pointermove', 0.6, 0.5, 16)
        expect(gestures.held()).toBe('spin')
        gestures.cancel()
        fire('pointermove', 0.9, 0.5, 32)
        fire('pointerup', 0.9, 0.5, 40)
        expect(calls.turns).toBe(1)
        expect(calls.commits).toBe(0)
        expect(gestures.held()).toBeNull()
        expect(captured.size).toBe(0)
    })

    it('drops a released flick', () => {
        const { gestures, fire, calls } = stage()
        fire('pointerdown', 0.5, 0.5, 0)
        fire('pointermove', 0.7, 0.5, 16)
        fire('pointerup', 0.7, 0.5, 20)
        expect(gestures.momentum()).not.toBe(0)
        const spins = calls.spins
        gestures.cancel()
        expect(gestures.momentum()).toBe(0)
        expect(calls.spins).toBe(spins + 1)
        gestures.cancel()
        expect(calls.spins).toBe(spins + 1)
        const commits = calls.commits
        gestures.advance(0.016)
        expect(calls.commits).toBe(commits)
    })

    it('leaves the stage alone on a right-click', () => {
        const { gestures, fire, calls, captured } = stage()
        fire('pointerdown', 0.5, 0.5, 0, 2)
        fire('pointerdown', 1.2, 0.5, 10, 2)
        fire('pointermove', 0.6, 0.5, 16, 2)
        expect(gestures.held()).toBeNull()
        expect(captured.size).toBe(0)
        expect(calls.turns + calls.lights).toBe(0)
    })

    it('stops moving a light once canceled', () => {
        const { gestures, fire, calls } = stage()
        fire('pointerdown', 1.2, 0.5, 0)
        expect(gestures.held()).toBe('light')
        gestures.cancel()
        fire('pointermove', 1.3, 0.5, 16)
        expect(calls.lights).toBe(1)
        expect(calls.dragged).toEqual([7, null])
    })

    it('tips with a downward drag and stops at the type\'s limit', () => {
        const { fire, calls } = stage()
        fire('pointerdown', 0.5, 0.3, 0)
        fire('pointermove', 0.5, 0.35, 16)
        expect(calls.poses.at(-1)!.tip).toBeGreaterThan(0)
        fire('pointermove', 0.5, 0.9, 32)
        expect(calls.poses.at(-1)).toEqual({ tilt: 0, tip: 60 })
    })

    it('zooms on a two-finger pinch without moving a light or turning the planet', () => {
        const { gestures, touch, calls, captured } = stage(200)
        // Finger 1 moves past slop inside the touch grace window before finger 2 arrives.
        touch('pointerdown', 10, 260, 100, 0)
        touch('pointermove', 10, 272, 100, 24)
        touch('pointerdown', 11, 160, 100, 40)
        expect(gestures.pinching()).toBe(true)
        touch('pointermove', 10, 322, 100, 56)
        expect(calls.pinchFactors).toHaveLength(1)
        expect(calls.pinchFactors[0]).toBeCloseTo(162 / 112, 5)
        // Lifting one finger keeps pinchLocked so the remaining finger cannot drag.
        touch('pointerup', 11, 160, 100, 72)
        touch('pointermove', 10, 360, 100, 190)
        expect(gestures.pinching()).toBe(true)
        expect(calls.pinchEnds).toBe(0)
        touch('pointerup', 10, 360, 100, 200)
        expect(gestures.pinching()).toBe(false)
        expect(calls.pinchEnds).toBe(1)
        expect(calls.turns + calls.lights + calls.poses.length + calls.commits).toBe(0)
        expect(captured.size).toBe(0)
        // Starting on the disc and sliding past slop inside grace before finger 2 lands leaves pose and phase untouched.
        touch('pointerdown', 20, 100, 100, 300)
        touch('pointermove', 20, 115, 115, 330)
        touch('pointerdown', 21, 180, 100, 350)
        touch('pointerup', 20, 115, 115, 370)
        touch('pointerup', 21, 180, 100, 380)
        expect(calls.turns + calls.lights + calls.poses.length + calls.commits).toBe(0)
    })

    it('keeps one-finger touch drags, quick swipes, and taps working on and off the disc', () => {
        const { gestures, touch, calls } = stage(200)
        expect(touchDragReady(TOUCH_GRACE_MS - 1, 20)).toBe(false)
        expect(touchDragReady(TOUCH_GRACE_MS, 7)).toBe(false)
        expect(touchDragReady(TOUCH_GRACE_MS, 8)).toBe(true)
        touch('pointerdown', 1, 100, 100, 0)
        touch('pointermove', 1, 130, 100, 32)
        expect(calls.turns).toBe(0)
        touch('pointermove', 1, 140, 100, TOUCH_GRACE_MS + 10)
        expect(gestures.held()).toBe('spin')
        expect(calls.turns).toBe(1)
        touch('pointerup', 1, 140, 100, TOUCH_GRACE_MS + 20)
        expect(gestures.held()).toBeNull()
        // A quick single-finger swipe finishing inside grace still turns on lift.
        touch('pointerdown', 4, 100, 100, 200)
        touch('pointermove', 4, 130, 100, 220)
        touch('pointerup', 4, 130, 100, 230)
        expect(calls.turns).toBe(2)
        touch('pointerdown', 2, 260, 100, 300)
        expect(calls.lights).toBe(0)
        touch('pointerup', 2, 260, 100, 340)
        expect(calls.lights).toBe(1)
        touch('pointerdown', 3, 260, 100, 400)
        touch('pointermove', 3, 280, 100, 400 + TOUCH_GRACE_MS + 10)
        expect(gestures.held()).toBe('light')
        expect(calls.lights).toBe(2)
        touch('pointerup', 3, 280, 100, 400 + TOUCH_GRACE_MS + 20)
        expect(gestures.held()).toBeNull()
    })

    it('does not add a false turn or flick when zoom changes during a held drag', () => {
        const { gestures, fire, calls, setScale } = stage(200)
        fire('pointerdown', 160, 100, 0)
        // Zoom doubles while the pointer stays parked at the same screen coordinates.
        setScale(400)
        fire('pointermove', 160, 100, 16)
        fire('pointerup', 160, 100, 20)
        expect(calls.turns).toBe(0)
        expect(calls.phaseDelta).toBe(0)
        expect(calls.poses).toEqual([])
        expect(gestures.momentum()).toBe(0)
    })

    it('ignores new drags while the shown planet differs from the active one, while still allowing pinch', () => {
        let ready = false
        const { gestures, fire, touch, calls } = stage(200, () => ready)
        fire('pointerdown', 100, 100, 0)
        fire('pointermove', 130, 100, 16)
        expect(gestures.held()).toBeNull()
        expect(calls.turns + calls.lights).toBe(0)
        touch('pointerdown', 1, 80, 100, 20)
        touch('pointerdown', 2, 180, 100, 30)
        touch('pointermove', 2, 230, 100, 40)
        expect(calls.pinchFactors).toHaveLength(1)
        touch('pointerup', 1, 80, 100, 50)
        touch('pointerup', 2, 230, 100, 60)
        ready = true
        fire('pointerdown', 100, 100, 100)
        expect(gestures.held()).toBe('spin')
    })

    it('releases every touch capture when canceled mid-pinch', () => {
        const { gestures, touch, captured } = stage(200)
        touch('pointerdown', 1, 80, 100, 0)
        touch('pointerdown', 2, 140, 100, 10)
        expect(captured.size).toBe(2)
        gestures.cancel()
        expect(captured.size).toBe(0)
        expect(gestures.pinching()).toBe(false)
    })
})

describe('stage zoom math', () => {
    it('keeps live framing invariant to ring distance and width while leaving export framing untouched', () => {
        const ringless = liveFramingScale(PLANETS.terranWet, 1.5, DEFAULT_KNOBS)
        const ringed = liveFramingScale(PLANETS.terranWet, 1.5, { ...DEFAULT_KNOBS, rings: [standingRing()] })
        const wideRing = { ...standingRing(), style: 'dust' as const, distance: RING_LIMITS.distance[1], width: RING_LIMITS.width[1], thickness: 1 }
        const wide = liveFramingScale(PLANETS.terranWet, 1.5, { ...DEFAULT_KNOBS, rings: [wideRing] })
        expect(ringed).toBe(ringless)
        expect(wide).toBe(ringless)
        expect(framingScale(PLANETS.terranWet, 1.5, { ...DEFAULT_KNOBS, rings: [wideRing] })).toBeLessThan(ringless)
    })

    it('sizes minimum zoom to fit the whole ring across wide rings and portrait stages', () => {
        const wideRing = { ...standingRing(), style: 'dust' as const, distance: RING_LIMITS.distance[1], width: RING_LIMITS.width[1], thickness: 1 }
        const knobs = { ...DEFAULT_KNOBS, rings: [wideRing] }
        const extent = bodyFrameExtent(PLANETS.terranWet, 100, knobs)
        for (const aspect of [1.6, 1, 0.5]) {
            const baseScale = liveFramingScale(PLANETS.terranWet, aspect, knobs)
            const [min, max] = zoomBounds(extent, baseScale, aspect)
            expect(min).toBeLessThan(MIN_ZOOM_FLOOR)
            expect(extent * baseScale * min).toBeCloseTo(STAGE_HEIGHT * Math.min(1, aspect), 6)
            expect(max).toBe(MAX_ZOOM)
        }
        const plainExtent = bodyFrameExtent(PLANETS.islands, 100, DEFAULT_KNOBS)
        const plainBase = liveFramingScale(PLANETS.islands, 1.5, DEFAULT_KNOBS)
        expect(fitTargetZoom(plainExtent, plainBase, 1.5)).toBeGreaterThan(DEFAULT_ZOOM)
        expect(zoomBounds(plainExtent, plainBase, 1.5)).toEqual([MIN_ZOOM_FLOOR, MAX_ZOOM])
    })

    it('snaps settled zoom to whole device pixels when close without clipping the lower stop', () => {
        const extent = bodyFrameExtent(PLANETS.islands, 100, DEFAULT_KNOBS)
        const baseScale = liveFramingScale(PLANETS.islands, 1.25, DEFAULT_KNOBS)
        const frameCells = bodyFrameCells(PLANETS.islands, 100, DEFAULT_KNOBS)
        const basePx = devicePxPerTexel(extent, baseScale, frameCells, 800)
        const bounds = zoomBounds(extent, baseScale, 1.25, basePx)
        const nearSix = 6.12 / basePx
        const snapped = snapZoomToDevicePixels(nearSix, bounds, basePx)
        expect(snapped * basePx).toBeCloseTo(6, 6)
        expect(Math.abs(effectiveMaxZoom(MAX_ZOOM, basePx) / MAX_ZOOM - 1)).toBeLessThanOrEqual(0.08)
        expect(bounds[1] * basePx).toBeCloseTo(Math.round(bounds[1] * basePx), 6)
        // A dense art grid where no integer is close does not jump.
        const denseCells = bodyFrameCells(PLANETS.islands, 1024, DEFAULT_KNOBS)
        const denseBasePx = devicePxPerTexel(bodyFrameExtent(PLANETS.islands, 1024, DEFAULT_KNOBS), baseScale, denseCells, 800)
        expect(snapZoomToDevicePixels(1, [MIN_ZOOM_FLOOR, MAX_ZOOM], denseBasePx)).toBe(1)
        expect(snapZoomToDevicePixels(bounds[0], bounds, basePx)).toBe(bounds[0])
        // Re-snapping preserves exact 1× at default and re-snaps non-default zoom when metrics change.
        expect(resnapSettledZoom(DEFAULT_ZOOM, bounds, basePx, true)).toBe(DEFAULT_ZOOM)
        let bufferHeight = 800
        let pixels = 100
        let resting = true
        const controller = createStageZoom({
            metrics: () => {
                const cells = bodyFrameCells(PLANETS.islands, pixels, DEFAULT_KNOBS)
                return {
                    extent: bodyFrameExtent(PLANETS.islands, pixels, DEFAULT_KNOBS),
                    baseScale: liveFramingScale(PLANETS.islands, 1.25, DEFAULT_KNOBS),
                    stageAspect: 1.25,
                    frameCells: cells,
                    bufferHeight,
                }
            },
            reducedMotion: () => true,
            onChange: (_zoom, _target, _bounds, mode) => { resting = mode.resting },
        })
        controller.syncMetrics()
        expect(controller.current()).toBe(DEFAULT_ZOOM)
        bufferHeight = 913
        controller.syncMetrics()
        expect(controller.current()).toBe(DEFAULT_ZOOM)
        controller.step(1)
        bufferHeight = 777
        controller.syncMetrics()
        const resizedBasePx = devicePxPerTexel(bodyFrameExtent(PLANETS.islands, pixels, DEFAULT_KNOBS), baseScale, frameCells, bufferHeight)
        expect(controller.current() * resizedBasePx).toBeCloseTo(Math.round(controller.current() * resizedBasePx), 6)
        pixels = 128
        controller.syncMetrics()
        const editedCells = bodyFrameCells(PLANETS.islands, pixels, DEFAULT_KNOBS)
        const editedBasePx = devicePxPerTexel(bodyFrameExtent(PLANETS.islands, pixels, DEFAULT_KNOBS), baseScale, editedCells, bufferHeight)
        expect(controller.current() * editedBasePx).toBeCloseTo(Math.round(controller.current() * editedBasePx), 6)
        controller.wheel(-100, 0, false)
        expect(controller.current()).toBe(controller.target())
        expect(resting).toBe(false)
        controller.pause()
        expect(resting).toBe(true)
        controller.dispose()
    })

    it('fits the visible scene outline in its current pose and resets back to default zoom', () => {
        const wideRing = { ...standingRing(), style: 'dust' as const, distance: RING_LIMITS.distance[1], width: RING_LIMITS.width[1], thickness: 1 }
        let knobs: PlanetKnobs = { ...DEFAULT_KNOBS, rings: [wideRing] }
        let stageAspect = 1.5
        let tilt = 0
        let lastFitZoom = 0
        const expectedFit = (): number => {
            const extent = bodyFrameExtent(PLANETS.terranWet, 100, knobs)
            const baseScale = liveFramingScale(PLANETS.terranWet, stageAspect, knobs)
            const frameCells = bodyFrameCells(PLANETS.terranWet, 100, knobs)
            const basePx = devicePxPerTexel(extent, baseScale, frameCells, 800)
            const bounds = zoomBounds(extent, baseScale, stageAspect, basePx)
            const half = visibleSceneHalfExtents(PLANETS.terranWet, 100, knobs, tilt)
            return clampZoom(fitSceneZoom(half, baseScale, stageAspect), bounds)
        }
        const controller = createStageZoom({
            metrics: () => {
                const cells = bodyFrameCells(PLANETS.terranWet, 100, knobs)
                return {
                    extent: bodyFrameExtent(PLANETS.terranWet, 100, knobs),
                    baseScale: liveFramingScale(PLANETS.terranWet, stageAspect, knobs),
                    stageAspect,
                    frameCells: cells,
                    bufferHeight: 800,
                    fitHalf: visibleSceneHalfExtents(PLANETS.terranWet, 100, knobs, tilt),
                }
            },
            reducedMotion: () => true,
            onChange: (_zoom, _target, _bounds, { fitZoom }) => { lastFitZoom = fitZoom },
        })
        controller.syncMetrics()
        const wideFit = expectedFit()
        expect(controller.current()).toBe(DEFAULT_ZOOM)
        expect(controller.fitZoom()).toBeCloseTo(wideFit, 6)
        expect(lastFitZoom).toBeCloseTo(wideFit, 6)
        expect(wideFit).toBeGreaterThanOrEqual(controller.bounds()[0])
        controller.fit()
        expect(controller.current()).toBeCloseTo(wideFit, 6)
        stageAspect = 0.75
        controller.syncMetrics()
        expect(controller.current()).toBeCloseTo(expectedFit(), 6)
        tilt = 40
        controller.syncMetrics()
        expect(controller.current()).toBeCloseTo(expectedFit(), 6)
        // Fit reserves the same room for a hidden outer ring.
        knobs = { ...DEFAULT_KNOBS, rings: [standingRing(), { ...wideRing, on: false }] }
        controller.syncMetrics()
        const hiddenRingFit = controller.fitZoom()
        expect(hiddenRingFit).toBeCloseTo(expectedFit(), 6)
        knobs = DEFAULT_KNOBS
        controller.syncMetrics()
        expect(hiddenRingFit).toBeLessThan(controller.fitZoom())
        expect(controller.fitZoom()).toBeCloseTo(expectedFit(), 6)
        controller.reset()
        expect(controller.current()).toBe(DEFAULT_ZOOM)
        controller.dispose()

        // A flat, tilted ring fits closer than the square frame and respects atmosphere overhang.
        const flatRing = { ...defaultRing(), equatorial: true, thickness: 0, distance: 0.3, width: 1.0 }
        const flatKnobs: PlanetKnobs = { ...DEFAULT_KNOBS, tip: 17, rings: [flatRing] }
        const aspect = 1680 / 1125
        const flatExtent = bodyFrameExtent(PLANETS.islands, 100, flatKnobs)
        const flatBase = liveFramingScale(PLANETS.islands, aspect, flatKnobs)
        const flatHalf = visibleSceneHalfExtents(PLANETS.islands, 100, flatKnobs, 20)
        const flatFit = fitSceneZoom(flatHalf, flatBase, aspect, FIT_STAGE_FILL)
        const squareFit = fitTargetZoom(flatExtent, flatBase, aspect)
        expect(flatHalf.y).toBeLessThan(flatHalf.x)
        expect(flatFit).toBeGreaterThan(squareFit)
        expect(visibleSceneHalfExtents(PLANETS.islands, 100, DEFAULT_KNOBS)).toEqual({
            x: HOST_RADIUS + ATMOSPHERE_OVERHANG,
            y: HOST_RADIUS + ATMOSPHERE_OVERHANG,
        })
        expect(visibleSceneHalfExtents(PLANETS.islands, 100, { ...DEFAULT_KNOBS, atmosphere: false })).toEqual({
            x: HOST_RADIUS,
            y: HOST_RADIUS,
        })
        const legacy = PLANETS.legacyRingedGasGiant
        expect(visibleSceneHalfExtents(legacy, 100, DEFAULT_KNOBS)).toEqual({ x: 1.5, y: 1.5 })
        const ringHidden = visibleSceneHalfExtents(legacy, 100, DEFAULT_KNOBS, 0, (index) => legacy.layers[index]?.node !== 'Ring')
        expect(ringHidden).toEqual({ x: HOST_RADIUS, y: HOST_RADIUS })
        expect(visibleSceneHalfExtents(legacy, 100, DEFAULT_KNOBS, 0, () => false)).toEqual(ringHidden)
    })

    it('steps wheel, pinch, and button zoom multiplicatively, deduplicates Safari gesture wheels, and skips easing under reduced motion', () => {
        const up = wheelZoomFactor(-100, 0, false)
        const down = wheelZoomFactor(100, 0, false)
        expect(up).toBeGreaterThan(1)
        expect(up * down).toBeCloseTo(1, 6)
        expect(wheelZoomFactor(-3, 1, false)).toBeGreaterThan(1)
        expect(wheelZoomFactor(-5, 0, true)).toBeGreaterThan(wheelZoomFactor(-5, 0, false))
        expect(wheelZoomFactor(-5000, 0, false)).toBeCloseTo(2, 6)
        expect(wheelZoomFactor(0, 0, false)).toBe(1)
        expect(isDuplicateGestureWheel(true, true, 100, -Infinity)).toBe(true)
        expect(isDuplicateGestureWheel(false, true, 100, -Infinity)).toBe(false)
        expect(isDuplicateGestureWheel(true, false, 150, 100)).toBe(true)
        expect(isDuplicateGestureWheel(true, false, 250, 100)).toBe(false)
        expect(pinchScale(100, 250)).toBe(2.5)
        const bounds: readonly [number, number] = [0.25, 8]
        const steppedUp = stepZoom(1, 1, bounds)
        expect(steppedUp).toBeGreaterThan(1)
        expect(stepZoom(steppedUp, -1, bounds)).toBe(DEFAULT_ZOOM)
        expect(easeZoom(1, 4, 0.016, false)).toBeGreaterThan(1)
        expect(easeZoom(1, 4, 0.016, false)).toBeLessThan(4)
        expect(easeZoom(1, 4, 0.016, true)).toBe(4)
        expect(formatZoom(1)).toBe('100%')
        expect(formatZoom(0.0447)).toBe('4%')
        expect(formatZoom(8)).toBe('800%')
    })

    it('accounts for zoom and throttled horizontal stretch in disc hit tests, drag deltas, and stage light clamping', () => {
        const rect = { left: 0, top: 0, width: 1000, height: 800 }
        const aspect = rect.width / rect.height
        const baseScale = liveFramingScale(PLANETS.terranWet, aspect, DEFAULT_KNOBS)
        const px1 = planetScaleOnStage(rect, baseScale, 1, aspect)
        const px8 = planetScaleOnStage(rect, baseScale, 8, aspect)
        const pxSmall = planetScaleOnStage(rect, baseScale, 0.1, aspect)
        expect(px1.x).toBeCloseTo(px1.y, 6)
        expect(px8.x).toBeCloseTo(px1.x * 8, 6)
        expect(px8.y).toBeCloseTo(px1.y * 8, 6)
        // A point 350 px right of center is outside the disc at 1×, well inside it at 8×.
        const at1 = pointerToBodyUv(850, 400, rect, px1)!
        const at8 = pointerToBodyUv(850, 400, rect, px8)!
        expect(isOnPlanetDisc(at1)).toBe(false)
        expect(isOnPlanetDisc(at8)).toBe(true)
        // An 80 px drag covers 1/8 as much body UV at 8× as at 1×.
        const d1 = pointerToBodyUv(580, 400, rect, px1)!.x - pointerToBodyUv(500, 400, rect, px1)!.x
        const d8 = pointerToBodyUv(580, 400, rect, px8)!.x - pointerToBodyUv(500, 400, rect, px8)!.x
        expect(d8).toBeCloseTo(d1 / 8, 6)
        // A canvas blitted at 1:1 then stretched to 1200×800 widens horizontal hit tests by 1.5×.
        const stretched = planetScaleOnStage({ width: 1200, height: 800 }, liveFramingScale(PLANETS.terranWet, 1, DEFAULT_KNOBS), 1, 1)
        expect(stretched.x).toBeCloseTo(stretched.y * 1.5, 6)
        expect(isOnPlanetDisc(pointerToBodyUv(600 + stretched.x * 0.49, 400, { left: 0, top: 0, width: 1200, height: 800 }, stretched)!)).toBe(true)
        expect(isOnPlanetDisc(pointerToBodyUv(600, 400 + stretched.y * 0.51, { left: 0, top: 0, width: 1200, height: 800 }, stretched)!)).toBe(false)
        const far = [3, 0] as const
        expect(clampBodyLocalToStage(far, rect, px1)[0]).toBeLessThan(1.5)
        expect(clampBodyLocalToStage(far, rect, pxSmall)[0]).toBe(3)
    })
})
