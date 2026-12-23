import type { PlanetRuntime } from '../tsl/registry'
import { POLE, axisSpin, slideAtLimit, trackball } from '../tsl/rock/pose'
import { COAST, createFlick } from './flick'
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
    /* Moves held back so far, which a spin replays once the touch proves to be a drag */
    readonly path: { readonly x: number, readonly y: number, readonly timeStamp: number }[]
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
    /* A disc turns about its center, so its flick only spins it */
    readonly turnsAsDisc: () => boolean
    readonly tipLimits: () => readonly [number, number]
    readonly turnPhase: (delta: number) => void
    readonly turnSolid: (dx: number, dy: number) => void
    /* Whole degrees, from the turn across the spin */
    readonly setPose: (pose: { tilt: number, tip: number }) => void
    readonly spun: () => void
    /* The body came to rest: settle its pose and write the address */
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
    /* True while any flick still turns the body */
    readonly coasting: () => boolean
    readonly advance: (dt: number) => void
    /* Ends a flick without writing the pose */
    readonly stopSpin: () => void
    /* Ends any held drag or pinch and drops every flick, without settling the pose or writing the address. */
    readonly cancel: () => void
}

// Quad widths
const BODY_RADIUS = 0.5
// Quad widths/s; below it a flicked body rests
const SPIN_REST = 0.02
// Turns/s about the axis; below it a flicked body rests
const PHASE_REST = 0.003
// Quad widths; a longer turn in one step could pass the pole and flip the pose
const MAX_COAST_STEP = 0.04
// Quad widths from the center; a coast or throw samples within it, since a point past the rim reads as the rim
const COAST_REACH = 0.3
// Quad widths from the center; inside it a straight pass reads as up to half a turn
const DISC_HUB = 0.05
// Single-finger drags wait out this slop and grace so a second finger can start a pinch first.
export const TOUCH_SLOP = 8
export const TOUCH_GRACE_MS = 90
const MIN_PINCH_SPAN = 10

export const touchDragReady = (elapsedMs: number, movedPx: number): boolean =>
    elapsedMs >= TOUCH_GRACE_MS && movedPx >= TOUCH_SLOP

/* A move across the surface around a point, which is pulled in from the rim */
const surfaceMove = ({ x, y }: Uv, dx: number, dy: number): [Uv, Uv] => {
    const pull = COAST_REACH / Math.max(COAST_REACH, Math.hypot(x - 0.5, y - 0.5))
    const at = { x: 0.5 + (x - 0.5) * pull, y: 0.5 + (y - 0.5) * pull }
    return [{ x: at.x - dx / 2, y: at.y - dy / 2 }, { x: at.x + dx / 2, y: at.y + dy / 2 }]
}

// The grabbed surface's distance from the turning point, so it keeps pace with the pointer
const surfaceRadius = (planet: PlanetRuntime, perTurn: number): number => Math.abs(perTurn / (2 * Math.PI * planet.phasePerQuad()))

export const setupStageGestures = (host: StageGestureHost): StageGestures => {
    const { stack } = host
    let mode: 'light' | 'spin' | null = null
    let pointerId = -1
    let draggedLight: number | null = null
    // Stored in screen px so each move maps both endpoints through the same zoom transform.
    let lastScreen: ScreenPoint = { x: 0, y: 0 }
    // A body that only spins: its hand, and its coast in phase units/s
    const phaseFlick = createFlick()
    let momentum = 0
    // Phase units/s of the coast's last step, which a lock that lands mid-coast carries on
    let turnRate = 0
    // A body that also tips: its hand, and its coast in quad widths/s
    const poseFlick = createFlick()
    let spin: readonly [number, number] = [0, 0]
    // Unrounded so slow moves add up
    let poseDrag: { tilt: number, tip: number } | null = null
    // The pose the last turn left, so a coast can tell when something else moved it
    let turnedPose = { tilt: 0, tip: 0 }
    let lastUv: Uv = { x: 0.5, y: 0.5 }
    const touches = new Map<number, { x: number, y: number }>()
    let pendingTouch: PendingTouch | null = null
    let pinchIds: readonly [number, number] | null = null
    let lastPinchSpan = 0
    // Holds off single-finger drags until every finger lifts after a pinch.
    let pinchLocked = false

    const canDrag = (): boolean => host.canDrag?.() ?? true

    const coasting = (): boolean => momentum !== 0 || spin[0] !== 0 || spin[1] !== 0

    const stopCoast = (): void => {
        if (!coasting()) return
        momentum = 0
        spin = [0, 0]
        host.spun()
    }

    const catchCoast = (): void => {
        if (!coasting()) return
        stopCoast()
        host.rest()
    }

    const spinsOnly = (): boolean => host.turnsAsDisc() || host.poseHeld()

    /* Drops any speed too small or blocked to turn the body, so a coast ends when nothing moves */
    const trimSpeeds = (): void => {
        const planet = host.planet()
        const perTurn = planet.phasePerTurn?.() ?? 1
        if (spinsOnly()) {
            if (coasting() && momentum === 0 && !planet.solid) momentum = turnRate
            spin = [0, 0]
        } else if (!planet.solid) spin = slideAtLimit(poseDrag ?? host.pose(), spin, host.tipLimits())
        if (Math.abs(momentum) < PHASE_REST * perTurn) momentum = 0
        if (Math.hypot(...spin) < SPIN_REST) spin = [0, 0]
    }

    const throwBody = (now: number): void => {
        const [x, y] = poseFlick.release(now)
        momentum = spinsOnly() ? phaseFlick.release(now)[0] * BODY_RADIUS * host.planet().phasePerQuad() : 0
        spin = spinsOnly() ? [0, 0] : [x * BODY_RADIUS, y * BODY_RADIUS]
        turnRate = 0
        trimSpeeds()
    }

    const endSpin = (): void => {
        if (coasting()) host.commit()
        else host.rest()
    }

    const clearDrag = (): void => {
        mode = null
        pointerId = -1
        poseDrag = null
        if (draggedLight === null) return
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
        clearDrag()
        if (wasSpin) host.rest()
    }

    /* Poses the body for a move between two quad points, by a hand or a coast, and returns the phase that goes with it;
       null on a body without a pose to turn */
    const turnPosed = (planet: PlanetRuntime, from: Uv, to: Uv): number | null => {
        const perTurn = planet.phasePerTurn?.()
        if (perTurn === undefined || !planet.spinPhase) return null
        // Read every step, so a lock that lands mid-turn stops the pose there
        const held = host.poseHeld()
        if (held) poseDrag = null
        const shown = host.pose()
        const radius = surfaceRadius(planet, perTurn)
        const [dx, dy] = [to.x - from.x, to.y - from.y]
        const turned = held ? { ...shown, spin: axisSpin(shown, dx, dy, radius) } : trackball(poseDrag ?? shown, dx, dy, host.tipLimits(), radius)
        const next = held ? shown : { tilt: Math.round(turned.tilt) % 360, tip: Math.round(turned.tip) + 0 }
        const dPhase = planet.spinPhase(from, to, shown, next, turned.spin)
        if (!held) {
            poseDrag = turned
            host.setPose(next)
        }
        turnedPose = next
        return dPhase
    }

    const entersPole = (planet: PlanetRuntime, dx: number, dy: number): boolean => {
        const lean = poseDrag ?? host.pose()
        const { tip } = trackball(lean, dx, dy, host.tipLimits(), surfaceRadius(planet, planet.phasePerTurn?.() ?? 1))
        return Math.abs(tip) > Math.max(POLE, Math.abs(lean.tip))
    }

    const coastPosed = (planet: PlanetRuntime, dt: number): void => {
        const { tilt, tip } = host.pose()
        // Another control posed the body, which ends the coast.
        if (tilt !== turnedPose.tilt || tip !== turnedPose.tip) {
            spin = [0, 0]
            return
        }
        const steps = Math.ceil(Math.hypot(...spin) * dt / MAX_COAST_STEP)
        let turned = 0
        for (let step = 0; step < steps; step += 1) {
            trimSpeeds()
            const [dx, dy] = [spin[0] * dt / steps, spin[1] * dt / steps]
            if (!coasting() || entersPole(planet, dx, dy)) {
                spin = [0, 0]
                break
            }
            const dPhase = turnPosed(planet, ...surfaceMove(lastUv, dx, dy)) ?? 0
            host.turnPhase(dPhase)
            turned += dPhase
        }
        if (steps > 0) turnRate = turned / dt
    }

    const applySpinStep = (fromPoint: ScreenPoint, toPoint: ScreenPoint, now: number): void => {
        const from = host.uvAt({ clientX: fromPoint.x, clientY: fromPoint.y })
        const to = host.uvAt({ clientX: toPoint.x, clientY: toPoint.y })
        if (!from || !to || (from.x === to.x && from.y === to.y)) return
        const planet = host.planet()
        const [dx, dy] = [to.x - from.x, to.y - from.y]
        const posed = planet.solid ? null : turnPosed(planet, from, to)
        if (planet.solid) host.turnSolid(dx, dy)
        else {
            const dPhase = posed ?? planet.dragPhase(from, to)
            host.turnPhase(dPhase)
            const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
            const disc = host.turnsAsDisc()
            let thrown = 0
            if (disc ? Math.hypot(mid.x - 0.5, mid.y - 0.5) >= DISC_HUB : host.poseHeld()) {
                // The surface races under a hand at the rim, so a throw there takes the speed of the same move farther in.
                const inner = disc ? dPhase : turnPosed(planet, ...surfaceMove(mid, dx, dy)) ?? dPhase
                thrown = Math.sign(dPhase) * Math.min(Math.abs(dPhase), Math.abs(inner)) / planet.phasePerQuad() / BODY_RADIUS
            }
            phaseFlick.move(thrown, 0, now)
        }
        if (planet.solid || posed !== null) poseFlick.move(dx / BODY_RADIUS, dy / BODY_RADIUS, now)
        lastUv = to
        host.spun()
        lastScreen = toPoint
    }

    const startSpin = (at: ScreenPoint, timeStamp: number): void => {
        lastScreen = at
        phaseFlick.begin(timeStamp / 1000)
        poseFlick.begin(timeStamp / 1000)
        stopCoast()
        poseDrag = null
    }

    const replaySpin = (pending: PendingTouch): void => {
        startSpin(pending, pending.timeStamp)
        for (const point of pending.path) applySpinStep(lastScreen, point, point.timeStamp / 1000)
    }

    stack.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') {
            touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
            stack.setPointerCapture(e.pointerId)
            if (touches.size >= 2) {
                pendingTouch = null
                abortDragForPinch()
                catchCoast()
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
                    kind: 'spin', lightId: null, moved: false, path: [],
                }
                return
            }
            const lightId = planet.lights ? host.pickLight(uv) : null
            if (lightId !== null) {
                pendingTouch = {
                    pointerId: e.pointerId, x: e.clientX, y: e.clientY, timeStamp: e.timeStamp,
                    kind: 'light', lightId, moved: false, path: [],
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
            startSpin({ x: e.clientX, y: e.clientY }, e.timeStamp)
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
                if (!touchDragReady(e.timeStamp - pendingTouch.timeStamp, movedPx)) {
                    pendingTouch.path.push({ x: e.clientX, y: e.clientY, timeStamp: e.timeStamp })
                    return
                }
                if (!canDrag()) {
                    pendingTouch = null
                    return
                }
                const pending = pendingTouch
                pendingTouch = null
                pointerId = pending.pointerId
                if (pending.kind === 'spin') {
                    mode = 'spin'
                    replaySpin(pending)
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
        const wasSpin = mode === 'spin'
        if (wasSpin && keepMomentum) throwBody(e.timeStamp / 1000)
        release()
        if (wasSpin) endSpin()
        else host.commit()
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
                if (pending.moved) {
                    // A quick single-finger flick completed inside the pinch grace period.
                    replaySpin(pending)
                    applySpinStep(lastScreen, { x: e.clientX, y: e.clientY }, e.timeStamp / 1000)
                    throwBody(e.timeStamp / 1000)
                    clearDrag()
                    endSpin()
                } else {
                    catchCoast()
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
        coasting,
        advance: (dt) => {
            if (!coasting()) return
            const planet = host.planet()
            trimSpeeds()
            if (momentum !== 0) host.turnPhase(momentum * dt)
            else if (planet.solid) host.turnSolid(spin[0] * dt, spin[1] * dt)
            else coastPosed(planet, dt)
            const decay = Math.exp(-dt / COAST)
            momentum *= decay
            spin = [spin[0] * decay, spin[1] * decay]
            trimSpeeds()
            if (!coasting()) host.rest()
        },
        stopSpin: stopCoast,
        cancel: () => {
            for (const id of touches.keys()) {
                if (stack.hasPointerCapture(id)) stack.releasePointerCapture(id)
            }
            const pinched = pinchLocked
            touches.clear()
            pendingTouch = null
            pinchIds = null
            lastPinchSpan = 0
            pinchLocked = false
            release()
            stopCoast()
            if (pinched) host.pinchEnd?.()
        },
    }
}
