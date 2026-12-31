import type { PlanetRuntime } from '../tsl/registry'
import { POLE, axisSpin, slideAtLimit, trackball, turnBy } from '../tsl/rock/pose'
import { COAST, createFlick, type Pace } from './flick'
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
    /* Moves a spin replays once the touch proves to be a drag */
    readonly path: { readonly x: number, readonly y: number, readonly timeStamp: number }[]
}

export interface StageGestureHost {
    readonly stack: Pick<HTMLElement, 'addEventListener' | 'setPointerCapture' | 'releasePointerCapture' | 'hasPointerCapture'>
    readonly planet: () => PlanetRuntime
    readonly uvAt: (point: ClientPoint) => Uv | null
    /* False while the canvas shows the previous planet */
    readonly canDrag?: () => boolean
    /* Runs at each press that can turn the body, and says how many CSS px a mouse has to move first */
    readonly grab?: (uv: Uv, touch: boolean) => number
    /* Degrees, as on screen */
    readonly pose: () => { tilt: number, tip: number }
    /* While true, a drag only spins the planet */
    readonly poseHeld: () => boolean
    readonly turnsAsDisc: () => boolean
    readonly tipLimits: () => readonly [number, number]
    readonly turnPhase: (delta: number) => void
    readonly turnSolid: (dx: number, dy: number) => void
    readonly setPose: (pose: { tilt: number, tip: number }) => void
    readonly spun: () => void
    /* false stops a thrown body at once */
    readonly coasts?: () => boolean
    /* True between whole degrees, unless motion is reduced */
    readonly loose: () => boolean
    /* Keeps this share of the body's distance from whole degrees */
    readonly settle: (kept: number) => void
    /* Ends on whole degrees and writes the address */
    readonly rest: () => void
    readonly pickLight: (uv: Uv) => number | null
    readonly moveLight: (id: number, uv: Uv) => void
    readonly showDragged: (id: number | null) => void
    readonly commit: () => void
    /* On a star, the taps may miss the disc. Each first tap runs `tap`. */
    readonly tap?: (uv: Uv, touch: boolean) => void
    readonly doubleTap?: (uv: Uv) => void
    readonly pinchZoom?: (factor: number) => void
    readonly pinchEnd?: () => void
}

export interface StageGestures {
    readonly held: () => 'light' | 'spin' | null
    readonly pinching: () => boolean
    readonly coasting: () => boolean
    readonly advance: (dt: number) => void
    /* Body radii/s, y down */
    readonly pace: () => Pace
    /* Phase units/s of a hand on the body, held between its moves until it stops */
    readonly turnPace: () => number
    /* Ends a coast, ease included, without writing the pose */
    readonly stopSpin: () => void
    /* Ends every drag, pinch, and flick without settling the pose or writing the address */
    readonly cancel: () => void
}

// Quad widths
const FULL_RADIUS = 0.5
// Quad widths/s
const SPIN_REST = 0.02
// Turns/s about the axis
const PHASE_REST = 0.003
// Quad widths; a longer turn in one step could pass the pole and flip the pose
const MAX_COAST_STEP = 0.04
// Quad widths from the center; a point past the rim reads as the rim
const COAST_REACH = 0.3
// Quad widths from the center; inside it a straight pass reads as up to half a turn
const DISC_HUB = 0.05
// CSS px; a drag waits out both, so a second finger can start a pinch first
export const TOUCH_SLOP = 8
export const TOUCH_GRACE_MS = 90
const MIN_PINCH_SPAN = 10
// From lift to lift, in ms and CSS px
const TAP_MS = 350
const TAP_PX = 28
// Seconds from the end of a turn to whole degrees
const SETTLE = 0.5
// Seconds without a move until a held body counts as still
const PARKED = 0.11
// Seconds that a hand's pace holds past its last move: at least this, and longer where its moves come farther apart
const BETWEEN_MOVES = 0.04
// Body radii/s
const FASTEST_PACE = 10.5
const STILL: Pace = [0, 0]

export const touchDragReady = (elapsedMs: number, movedPx: number): boolean =>
    elapsedMs >= TOUCH_GRACE_MS && movedPx >= TOUCH_SLOP

const easeOut = (left: number): number => left * left * (3 - 2 * left)

/* Capped by length, so the cap never bends a drag */
const blendPace = (before: Pace, [x, y]: Pace): Pace => {
    const fit = FASTEST_PACE / Math.max(FASTEST_PACE, Math.hypot(x, y))
    return before === STILL ? [x * fit, y * fit] : [(before[0] + x * fit) / 2, (before[1] + y * fit) / 2]
}

const grabs = (planet: PlanetRuntime, uv: Uv): boolean =>
    planet.star !== undefined || (planet.solid?.covers(uv.x, uv.y) ?? isOnPlanetDisc(uv))

const bodyRadius = ({ star }: PlanetRuntime): number => FULL_RADIUS * (star?.size() ?? 1)

const turnOver = (lean: { tilt: number, tip: number }, dx: number, dy: number, radius: number): { tilt: number, tip: number, spin: number } => {
    const { pose, spin } = turnBy(lean, [dx / radius, dy / radius])
    return { ...pose, spin }
}

const surfaceMove = ({ x, y }: Uv, dx: number, dy: number): [Uv, Uv] => {
    const pull = COAST_REACH / Math.max(COAST_REACH, Math.hypot(x - 0.5, y - 0.5))
    const at = { x: 0.5 + (x - 0.5) * pull, y: 0.5 + (y - 0.5) * pull }
    return [{ x: at.x - dx / 2, y: at.y - dy / 2 }, { x: at.x + dx / 2, y: at.y + dy / 2 }]
}

// Quad widths
const surfaceRadius = (planet: PlanetRuntime, perTurn: number): number => Math.abs(perTurn / (2 * Math.PI * planet.phasePerQuad()))

export const setupStageGestures = (host: StageGestureHost): StageGestures => {
    const { stack } = host
    let mode: 'light' | 'spin' | null = null
    let pointerId = -1
    let draggedLight: number | null = null
    // Screen px, so each move maps both endpoints through the same zoom
    let lastScreen: ScreenPoint = { x: 0, y: 0 }
    // For a body that only spins; momentum is in phase units/s
    const phaseFlick = createFlick()
    // In phase units, for turnPace
    const turnFlick = createFlick()
    let moveGap = 0
    let momentum = 0
    // Phase units/s, which a lock that lands mid-coast carries on
    let turnRate = 0
    // For a body that also tips; spin is in quad widths/s
    const poseFlick = createFlick()
    let spin: readonly [number, number] = [0, 0]
    // 1 when the body starts to settle, 0 once it rests
    let settling = 0
    // The pose the last turn left, so a coast can tell when something else moved it
    let turnedPose = { tilt: 0, tip: 0 }
    let lastUv: Uv = { x: 0.5, y: 0.5 }
    let handPace = STILL
    // Seconds, on the events' clock
    let movedAt = 0
    // Seconds of frames since the hand last moved the body
    let parked = 0
    // Where the press began, until it moves past the slop
    let pressed: ScreenPoint | null = null
    // CSS px that a mouse still has to move before it turns anything
    let sticky = 0
    let tapped: (ScreenPoint & { readonly time: number }) | null = null
    const touches = new Map<number, { x: number, y: number }>()
    let pendingTouch: PendingTouch | null = null
    let pinchIds: readonly [number, number] | null = null
    let lastPinchSpan = 0
    // Holds off single-finger drags until every finger lifts after a pinch.
    let pinchLocked = false

    const canDrag = (): boolean => host.canDrag?.() ?? true

    const thrown = (): boolean => momentum !== 0 || spin[0] !== 0 || spin[1] !== 0
    const coasting = (): boolean => thrown() || settling > 0

    const stopCoast = (): void => {
        if (!coasting()) return
        momentum = settling = 0
        spin = [0, 0]
        host.spun()
    }

    const catchCoast = (): void => {
        if (!coasting()) return
        stopCoast()
        host.rest()
    }

    const tap = (e: PointerEvent): void => {
        const pair = tapped !== null && e.timeStamp - tapped.time <= TAP_MS && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) <= TAP_PX
        tapped = pair ? null : { x: e.clientX, y: e.clientY, time: e.timeStamp }
        const uv = host.uvAt(e)
        if (uv && pair) host.doubleTap?.(uv)
        else if (uv) host.tap?.(uv, e.pointerType === 'touch')
    }

    const spinsOnly = (): boolean => host.turnsAsDisc() || host.poseHeld()

    const alongSpin = (speed: number): Pace => {
        const { tilt, tip } = host.pose()
        const [turn, shown] = [tilt * Math.PI / 180, speed * Math.cos(tip * Math.PI / 180)]
        return [shown * Math.cos(turn), shown * Math.sin(turn)]
    }

    const trimSpeeds = (): void => {
        const planet = host.planet()
        const perTurn = planet.phasePerTurn?.() ?? 1
        if (spinsOnly()) {
            // Crossing the pole jumps the phase half a turn in one step, so a star takes its rate from the throw.
            if (thrown() && momentum === 0 && !planet.solid) momentum = planet.star ? turnPosed(planet, { x: 0, y: 0 }, { x: spin[0], y: spin[1] }) ?? 0 : turnRate
            spin = [0, 0]
        } else if (!planet.solid && !planet.star) spin = slideAtLimit(host.pose(), spin, host.tipLimits())
        if (Math.abs(momentum) < PHASE_REST * perTurn) momentum = 0
        if (Math.hypot(...spin) < SPIN_REST) spin = [0, 0]
    }

    const throwBody = (now: number): void => {
        const [x, y] = poseFlick.release(now)
        const radius = bodyRadius(host.planet())
        momentum = spinsOnly() ? phaseFlick.release(now)[0] * radius * host.planet().phasePerQuad() : 0
        spin = spinsOnly() ? [0, 0] : [x * radius, y * radius]
        turnRate = 0
        trimSpeeds()
    }

    const land = (): void => {
        if (host.loose()) settling = 1
        else host.rest()
    }

    const endSpin = (): void => {
        if (!thrown()) land()
        if (coasting()) host.commit()
    }

    const clearDrag = (): void => {
        mode = null
        sticky = 0
        pointerId = -1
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

    /* Returns the phase that goes with the new pose; null on a body without a pose to turn */
    const turnPosed = (planet: PlanetRuntime, from: Uv, to: Uv): number | null => {
        const perTurn = planet.phasePerTurn?.()
        if (perTurn === undefined || !planet.spinPhase) return null
        // Read every step, so a lock that lands mid-turn stops the pose there
        const held = host.poseHeld()
        const shown = host.pose()
        const radius = surfaceRadius(planet, perTurn)
        const [dx, dy] = [to.x - from.x, to.y - from.y]
        const { spin: turn, ...next } = held ? { ...shown, spin: axisSpin(shown, dx, dy, radius) }
            : planet.star ? turnOver(shown, dx, dy, bodyRadius(planet)) : trackball(shown, dx, dy, host.tipLimits(), radius)
        const dPhase = planet.spinPhase(from, to, shown, next, turn)
        if (!held) host.setPose(next)
        turnedPose = next
        return dPhase
    }

    const entersPole = (planet: PlanetRuntime, dx: number, dy: number): boolean => {
        const lean = host.pose()
        const { tip } = trackball(lean, dx, dy, host.tipLimits(), surfaceRadius(planet, planet.phasePerTurn?.() ?? 1))
        return Math.abs(tip) > Math.max(POLE, Math.abs(lean.tip))
    }

    const coastPosed = (planet: PlanetRuntime, dt: number): void => {
        const { tilt, tip } = host.pose()
        if (tilt !== turnedPose.tilt || tip !== turnedPose.tip) {
            spin = [0, 0]
            return
        }
        const steps = Math.ceil(Math.hypot(...spin) * dt / MAX_COAST_STEP)
        let turned = 0
        for (let step = 0; step < steps; step += 1) {
            trimSpeeds()
            const [dx, dy] = [spin[0] * dt / steps, spin[1] * dt / steps]
            if (!thrown() || (!planet.star && entersPole(planet, dx, dy))) {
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
        if (pressed && Math.hypot(toPoint.x - pressed.x, toPoint.y - pressed.y) >= TOUCH_SLOP) pressed = tapped = null
        const from = host.uvAt({ clientX: fromPoint.x, clientY: fromPoint.y })
        const to = host.uvAt({ clientX: toPoint.x, clientY: toPoint.y })
        if (!from || !to || (from.x === to.x && from.y === to.y)) return
        const planet = host.planet()
        const [dx, dy] = [to.x - from.x, to.y - from.y]
        const radius = bodyRadius(planet)
        const posed = planet.solid ? null : turnPosed(planet, from, to)
        let thrown = 0
        if (planet.solid) host.turnSolid(dx, dy)
        else {
            const dPhase = posed ?? planet.dragPhase(from, to)
            host.turnPhase(dPhase)
            turnFlick.move(dPhase, 0, now)
            const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
            const disc = host.turnsAsDisc()
            if (disc ? Math.hypot(mid.x - 0.5, mid.y - 0.5) >= DISC_HUB : host.poseHeld()) {
                // The surface races under a hand at the rim, so a throw there takes the speed of a move farther in.
                const inner = disc ? dPhase : turnPosed(planet, ...surfaceMove(mid, dx, dy)) ?? dPhase
                thrown = Math.sign(dPhase) * Math.min(Math.abs(dPhase), Math.abs(inner)) / planet.phasePerQuad() / radius
            }
            phaseFlick.move(thrown, 0, now)
        }
        if (planet.solid || posed !== null) poseFlick.move(dx / radius, dy / radius, now)
        const [x, y] = host.poseHeld() ? alongSpin(thrown) : [dx / radius, dy / radius]
        const seconds = Math.max(0.001, now - movedAt)
        moveGap = seconds
        handPace = blendPace(seconds > PARKED ? STILL : handPace, [x / seconds, y / seconds])
        movedAt = now
        parked = 0
        lastUv = to
        host.spun()
        lastScreen = toPoint
    }

    const startSpin = (at: ScreenPoint, timeStamp: number): void => {
        lastScreen = pressed = at
        handPace = STILL
        movedAt = timeStamp / 1000
        phaseFlick.begin(timeStamp / 1000)
        turnFlick.begin(timeStamp / 1000)
        moveGap = 0
        poseFlick.begin(timeStamp / 1000)
        stopCoast()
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
                pendingTouch = tapped = null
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
            if (grabs(planet, uv)) {
                host.grab?.(uv, true)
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
        if (grabs(planet, uv)) {
            sticky = host.grab?.(uv, false) ?? 0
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
        if (sticky && Math.hypot(e.clientX - lastScreen.x, e.clientY - lastScreen.y) < sticky) return
        // Past the slop it is a turn, so its release is no tap
        if (sticky) pressed = tapped = null
        sticky = 0
        applySpinStep(lastScreen, { x: e.clientX, y: e.clientY }, e.timeStamp / 1000)
    })

    const endDrag = (e: PointerEvent, keepMomentum: boolean): void => {
        if (e.pointerId !== pointerId) return
        const wasSpin = mode === 'spin'
        if (wasSpin && keepMomentum && (host.coasts?.() ?? true)) throwBody(e.timeStamp / 1000)
        release()
        if (wasSpin) endSpin()
        else host.commit()
        if (wasSpin && keepMomentum && pressed) tap(e)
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
                    replaySpin(pending)
                    applySpinStep(lastScreen, { x: e.clientX, y: e.clientY }, e.timeStamp / 1000)
                    if (host.coasts?.() ?? true) throwBody(e.timeStamp / 1000)
                    clearDrag()
                    endSpin()
                } else {
                    catchCoast()
                    tap(e)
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
            parked += dt
            if (settling > 0) {
                const left = Math.max(0, settling - dt / SETTLE)
                host.settle(easeOut(left) / easeOut(settling))
                settling = left
                if (left === 0) host.rest()
                return
            }
            if (!thrown()) return
            const planet = host.planet()
            trimSpeeds()
            if (momentum !== 0) host.turnPhase(momentum * dt)
            else if (planet.solid) host.turnSolid(spin[0] * dt, spin[1] * dt)
            else coastPosed(planet, dt)
            const decay = Math.exp(-dt / COAST)
            momentum *= decay
            spin = [spin[0] * decay, spin[1] * decay]
            trimSpeeds()
            if (!thrown()) land()
        },
        pace: () => {
            const radius = bodyRadius(host.planet())
            if (momentum !== 0) return alongSpin(momentum / host.planet().phasePerQuad() / radius)
            if (thrown()) return [spin[0] / radius, spin[1] / radius]
            return mode === 'spin' && parked <= PARKED ? handPace : STILL
        },
        turnPace: () => mode === 'spin' && parked <= Math.min(PARKED, Math.max(BETWEEN_MOVES, 2 * moveGap)) ? turnFlick.pace()[0] : 0,
        stopSpin: stopCoast,
        cancel: () => {
            for (const id of touches.keys()) {
                if (stack.hasPointerCapture(id)) stack.releasePointerCapture(id)
            }
            const pinched = pinchLocked
            touches.clear()
            pendingTouch = tapped = null
            pinchIds = null
            lastPinchSpan = 0
            pinchLocked = false
            release()
            stopCoast()
            if (pinched) host.pinchEnd?.()
        },
    }
}
