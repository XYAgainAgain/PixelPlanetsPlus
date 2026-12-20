import type { PlanetRuntime } from '../tsl/registry'
import { trackball } from '../tsl/rock/pose'
import { isOnPlanetDisc, pinchScale } from './stageZoom'

type Uv = { x: number, y: number }
type ScreenPoint = { readonly x: number, readonly y: number }
type ClientPoint = { readonly clientX: number, readonly clientY: number }

interface PendingTouch {
    readonly pointerId: number
    readonly x: number
    readonly y: number
    readonly timeStamp: number
    readonly kind: 'spin' | 'light'
    readonly lightId: number | null
    moved: boolean
    lastTimeStamp: number
}

export interface StageGestureHost {
    readonly stack: Pick<HTMLElement, 'addEventListener' | 'setPointerCapture' | 'releasePointerCapture' | 'hasPointerCapture'>
    readonly planet: () => PlanetRuntime
    readonly uvAt: (point: ClientPoint) => Uv | null
    /* False while the canvas shows a previous planet during shader compilation. */
    readonly canDrag?: () => boolean
    /* Degrees */
    readonly pose: () => { tilt: number, tip: number }
    /* While true, a drag only spins the planet */
    readonly poseHeld: () => boolean
    readonly tipLimits: () => readonly [number, number]
    readonly turnPhase: (delta: number) => void
    readonly turnSolid: (dx: number, dy: number) => void
    /* Whole degrees, from the drag's turn across the spin */
    readonly setPose: (pose: { tilt: number, tip: number }) => void
    readonly spun: () => void
    readonly rest: () => void
    readonly pickLight: (uv: Uv) => number | null
    readonly moveLight: (id: number, uv: Uv) => void
    readonly showDragged: (id: number | null) => void
    readonly commit: () => void
    readonly pinchZoom?: (factor: number) => void
    readonly pinchEnd?: () => void
}

export interface StageGestures {
    readonly held: () => 'light' | 'spin' | null
    readonly pinching: () => boolean
    /* Phase units per second left from a flick */
    readonly momentum: () => number
    readonly advance: (dt: number) => void
    readonly stopSpin: () => void
    /* Ends any held drag and drops every flick, without touching the planet or the address. */
    readonly cancel: () => void
}

const MOMENTUM_TAU = 0.5
// Quad widths/s; faster samples are glitches, not intent
const MAX_FLICK_QUADS = 20
// Quad widths/s; below it a flicked solid body rests
const SPIN_REST = 0.02
// Single-finger drags wait out this slop and grace so a second finger can start a pinch first.
export const TOUCH_SLOP = 8
export const TOUCH_GRACE_MS = 90
const MIN_PINCH_SPAN = 10

export const touchDragReady = (elapsedMs: number, movedPx: number): boolean =>
    elapsedMs >= TOUCH_GRACE_MS && movedPx >= TOUCH_SLOP

// Blended so one stuttering frame can't set the flick.
const blendFlick = (previous: number, sample: number, limit: number): number => {
    const capped = Math.max(-limit, Math.min(limit, sample))
    return previous === 0 ? capped : previous * 0.5 + capped * 0.5
}

export const setupStageGestures = (host: StageGestureHost): StageGestures => {
    const { stack } = host
    let mode: 'light' | 'spin' | null = null
    let pointerId = -1
    let draggedLight: number | null = null
    // Stored in screen px so each move maps both endpoints through the same zoom transform.
    let lastScreen: ScreenPoint = { x: 0, y: 0 }
    let lastDragT = 0
    let dragVelocity = 0
    // Solid body drag and flick speeds, quad widths/s: across, down
    let dragSpin: readonly [number, number] = [0, 0]
    // Unrounded so slow moves add up
    let poseDrag: { tilt: number, tip: number } | null = null
    let momentum = 0
    let spin: readonly [number, number] = [0, 0]
    const touches = new Map<number, { x: number, y: number }>()
    let pendingTouch: PendingTouch | null = null
    let pinchIds: readonly [number, number] | null = null
    let lastPinchSpan = 0
    // Holds off single-finger drags until every finger lifts after a pinch.
    let pinchLocked = false

    const canDrag = (): boolean => host.canDrag?.() ?? true

    const stopCoast = (): void => {
        if (momentum === 0) return
        momentum = 0
        host.spun()
    }

    const rest = (): void => {
        spin = [0, 0]
        host.rest()
    }

    const clearDrag = (): void => {
        mode = null
        pointerId = -1
        dragVelocity = 0
        dragSpin = [0, 0]
        poseDrag = null
        draggedLight = null
        host.showDragged(null)
    }

    const release = (): void => {
        if (stack.hasPointerCapture(pointerId)) stack.releasePointerCapture(pointerId)
        clearDrag()
    }

    const startPinchPair = (): void => {
        const iterator = touches.entries()
        const first = iterator.next().value
        const second = iterator.next().value
        if (!first || !second) {
            pinchIds = null
            lastPinchSpan = 0
            return
        }
        pinchIds = [first[0], second[0]]
        const span = Math.hypot(second[1].x - first[1].x, second[1].y - first[1].y)
        lastPinchSpan = span >= MIN_PINCH_SPAN ? span : 0
    }

    const abortDragForPinch = (): void => {
        if (mode === null) return
        const wasSpin = mode === 'spin'
        if (!touches.has(pointerId) && stack.hasPointerCapture(pointerId)) stack.releasePointerCapture(pointerId)
        if (wasSpin) rest()
        clearDrag()
        if (wasSpin) host.commit()
    }

    const applySpinStep = (fromPoint: ScreenPoint, toPoint: ScreenPoint, now: number): void => {
        const from = host.uvAt({ clientX: fromPoint.x, clientY: fromPoint.y })
        const to = host.uvAt({ clientX: toPoint.x, clientY: toPoint.y })
        if (!from || !to || (from.x === to.x && from.y === to.y)) return
        const planet = host.planet()
        const dt = now - lastDragT
        if (planet.solid) {
            const [dx, dy] = [to.x - from.x, to.y - from.y]
            host.turnSolid(dx, dy)
            if (dt > 0) dragSpin = [blendFlick(dragSpin[0], dx / dt, MAX_FLICK_QUADS), blendFlick(dragSpin[1], dy / dt, MAX_FLICK_QUADS)]
        } else {
            const perTurn = planet.phasePerTurn?.()
            let dPhase = planet.dragPhase(from, to)
            if (perTurn !== undefined && planet.spinPhase) {
                // Read every move, so a lock that lands mid-drag stops the pose there
                const held = host.poseHeld()
                if (held) poseDrag = null
                const shown = host.pose()
                // The grabbed surface's distance from the turning point, so it keeps pace with the pointer
                const radius = Math.abs(perTurn / (2 * Math.PI * planet.phasePerQuad()))
                const turned = trackball(poseDrag ?? shown, to.x - from.x, to.y - from.y, host.tipLimits(), radius)
                const next = held ? shown : { tilt: Math.round(turned.tilt) % 360, tip: Math.round(turned.tip) + 0 }
                dPhase = planet.spinPhase(from, to, shown, next, turned.spin)
                if (!held) {
                    poseDrag = turned
                    host.setPose(next)
                }
            }
            host.turnPhase(dPhase)
            if (dt > 0) dragVelocity = blendFlick(dragVelocity, dPhase / dt, MAX_FLICK_QUADS * Math.abs(planet.phasePerQuad()))
        }
        host.spun()
        lastScreen = toPoint
        lastDragT = now
    }

    stack.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') {
            touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
            stack.setPointerCapture(e.pointerId)
            if (touches.size >= 2) {
                pendingTouch = null
                abortDragForPinch()
                pinchLocked = true
                if (pinchIds === null) startPinchPair()
                return
            }
            if (pinchLocked || mode !== null || !canDrag()) return
            const uv = host.uvAt(e)
            if (!uv) return
            const planet = host.planet()
            if (planet.solid ? planet.solid.covers(uv.x, uv.y) : isOnPlanetDisc(uv)) {
                pendingTouch = {
                    pointerId: e.pointerId, x: e.clientX, y: e.clientY, timeStamp: e.timeStamp,
                    kind: 'spin', lightId: null, moved: false, lastTimeStamp: e.timeStamp,
                }
                return
            }
            const lightId = planet.lights ? host.pickLight(uv) : null
            if (lightId !== null) {
                pendingTouch = {
                    pointerId: e.pointerId, x: e.clientX, y: e.clientY, timeStamp: e.timeStamp,
                    kind: 'light', lightId, moved: false, lastTimeStamp: e.timeStamp,
                }
            }
            return
        }
        if (mode !== null || pinchLocked || touches.size > 0 || e.button !== 0 || !canDrag()) return
        const uv = host.uvAt(e)
        if (!uv) return
        stack.setPointerCapture(e.pointerId)
        pointerId = e.pointerId
        const planet = host.planet()
        if (planet.solid ? planet.solid.covers(uv.x, uv.y) : isOnPlanetDisc(uv)) {
            mode = 'spin'
            lastScreen = { x: e.clientX, y: e.clientY }
            lastDragT = e.timeStamp / 1000
            dragVelocity = 0
            stopCoast()
            dragSpin = [0, 0]
            poseDrag = null
            spin = [0, 0]
            return
        }
        draggedLight = planet.lights ? host.pickLight(uv) : null
        if (draggedLight === null) {
            stack.releasePointerCapture(e.pointerId)
            pointerId = -1
            return
        }
        mode = 'light'
        host.moveLight(draggedLight, uv)
        host.showDragged(draggedLight)
    })

    stack.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') {
            if (!touches.has(e.pointerId)) return
            touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
            if (pinchIds !== null) {
                const a = touches.get(pinchIds[0])
                const b = touches.get(pinchIds[1])
                if (a && b) {
                    const span = Math.hypot(b.x - a.x, b.y - a.y)
                    if (lastPinchSpan >= MIN_PINCH_SPAN && span >= MIN_PINCH_SPAN) {
                        const factor = pinchScale(lastPinchSpan, span)
                        lastPinchSpan = span
                        if (factor !== 1) host.pinchZoom?.(factor)
                    } else if (span >= MIN_PINCH_SPAN) {
                        lastPinchSpan = span
                    }
                }
                return
            }
            if (pinchLocked) return
            if (pendingTouch && e.pointerId === pendingTouch.pointerId) {
                const movedPx = Math.hypot(e.clientX - pendingTouch.x, e.clientY - pendingTouch.y)
                if (movedPx >= TOUCH_SLOP) pendingTouch.moved = true
                pendingTouch.lastTimeStamp = e.timeStamp
                if (!touchDragReady(e.timeStamp - pendingTouch.timeStamp, movedPx)) return
                if (!canDrag()) {
                    pendingTouch = null
                    return
                }
                const pending = pendingTouch
                pendingTouch = null
                pointerId = pending.pointerId
                if (pending.kind === 'spin') {
                    mode = 'spin'
                    lastScreen = { x: pending.x, y: pending.y }
                    lastDragT = pending.timeStamp / 1000
                    dragVelocity = 0
                    stopCoast()
                    dragSpin = [0, 0]
                    poseDrag = null
                    spin = [0, 0]
                } else {
                    mode = 'light'
                    draggedLight = pending.lightId
                    host.showDragged(draggedLight)
                }
            }
        }
        if (mode === null || e.pointerId !== pointerId) return
        // A context menu can swallow the release, so a move with nothing held ends the drag.
        if (e.pointerType !== 'touch' && e.buttons === 0) {
            endDrag(e, false)
            return
        }
        if (mode === 'light') {
            const uv = host.uvAt(e)
            if (uv) host.moveLight(draggedLight!, uv)
            return
        }
        applySpinStep(lastScreen, { x: e.clientX, y: e.clientY }, e.timeStamp / 1000)
    })

    const endDrag = (e: PointerEvent, keepMomentum: boolean): void => {
        if (e.pointerId !== pointerId) return
        if (mode === 'spin' && keepMomentum) {
            // A pointer parked for a beat before release is a placement, not a throw
            const thrown = (e.timeStamp / 1000 - lastDragT) < 0.12
            momentum = thrown ? dragVelocity : 0
            spin = thrown ? dragSpin : [0, 0]
        }
        if (mode === 'spin' && Math.hypot(...spin) < SPIN_REST) rest()
        release()
        host.commit()
    }
    const endTouch = (e: PointerEvent, keepAction: boolean): void => {
        if (!touches.has(e.pointerId)) return
        touches.delete(e.pointerId)
        if (stack.hasPointerCapture(e.pointerId)) stack.releasePointerCapture(e.pointerId)
        if (pinchIds !== null) {
            if (touches.size >= 2) {
                if (pinchIds[0] === e.pointerId || pinchIds[1] === e.pointerId) startPinchPair()
            } else {
                pinchIds = null
                lastPinchSpan = 0
                if (touches.size === 0) {
                    pinchLocked = false
                    host.pinchEnd?.()
                }
            }
            return
        }
        if (pinchLocked) {
            if (touches.size === 0) {
                pinchLocked = false
                host.pinchEnd?.()
            }
            return
        }
        if (pendingTouch && e.pointerId === pendingTouch.pointerId) {
            const pending = pendingTouch
            pendingTouch = null
            if (!keepAction || !canDrag()) return
            if (pending.kind === 'light' && pending.lightId !== null) {
                const uv = host.uvAt(e)
                if (uv) {
                    host.moveLight(pending.lightId, uv)
                    host.commit()
                }
            } else if (pending.kind === 'spin') {
                stopCoast()
                if (pending.moved) {
                    // A quick single-finger flick completed inside the pinch grace period.
                    lastScreen = { x: pending.x, y: pending.y }
                    lastDragT = pending.timeStamp / 1000
                    dragVelocity = 0
                    dragSpin = [0, 0]
                    poseDrag = null
                    spin = [0, 0]
                    applySpinStep(lastScreen, { x: e.clientX, y: e.clientY }, e.timeStamp / 1000)
                    const thrown = (e.timeStamp - pending.lastTimeStamp) < 120
                    momentum = thrown ? dragVelocity : 0
                    spin = thrown ? dragSpin : [0, 0]
                    if (Math.hypot(...spin) < SPIN_REST) rest()
                    clearDrag()
                    host.commit()
                } else if (spin[0] !== 0 || spin[1] !== 0) {
                    rest()
                }
            }
            return
        }
        if (mode !== null && e.pointerId === pointerId) endDrag(e, keepAction)
    }
    stack.addEventListener('pointerup', (e) => {
        if (e.pointerType === 'touch') endTouch(e, true)
        else endDrag(e, true)
    })
    stack.addEventListener('pointercancel', (e) => {
        if (e.pointerType === 'touch') endTouch(e, false)
        else endDrag(e, false)
    })
    stack.addEventListener('lostpointercapture', (e) => {
        if (e.pointerType === 'touch') endTouch(e, false)
        else if (mode !== null) endDrag(e, false)
    })

    return {
        held: () => mode,
        pinching: () => pinchIds !== null || pinchLocked,
        momentum: () => momentum,
        advance: (dt) => {
            if (momentum !== 0) {
                momentum *= Math.exp(-dt / MOMENTUM_TAU)
                if (Math.abs(momentum) < host.planet().phaseRate) {
                    momentum = 0
                    host.spun()
                    host.commit()
                }
            }
            if (spin[0] !== 0 || spin[1] !== 0) {
                host.turnSolid(spin[0] * dt, spin[1] * dt)
                const decay = Math.exp(-dt / MOMENTUM_TAU)
                spin = [spin[0] * decay, spin[1] * decay]
                if (Math.hypot(...spin) < SPIN_REST) rest()
            }
        },
        stopSpin: () => { spin = [0, 0] },
        cancel: () => {
            for (const id of touches.keys()) {
                if (stack.hasPointerCapture(id)) stack.releasePointerCapture(id)
            }
            touches.clear()
            pendingTouch = null
            pinchIds = null
            lastPinchSpan = 0
            pinchLocked = false
            release()
            stopCoast()
            spin = [0, 0]
        },
    }
}
