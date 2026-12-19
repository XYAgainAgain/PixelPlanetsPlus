import type { PlanetRuntime } from '../tsl/registry'
import { trackball } from '../tsl/rock/pose'

type Uv = { x: number, y: number }

export interface StageGestureHost {
    readonly stack: Pick<HTMLElement, 'addEventListener' | 'setPointerCapture' | 'releasePointerCapture' | 'hasPointerCapture'>
    readonly planet: () => PlanetRuntime
    readonly uvAt: (event: PointerEvent) => Uv | null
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
}

export interface StageGestures {
    readonly held: () => 'light' | 'spin' | null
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
    let lastDrag: Uv = { x: 0, y: 0 }
    let lastDragT = 0
    let dragVelocity = 0
    // Solid body drag and flick speeds, quad widths/s: across, down
    let dragSpin: readonly [number, number] = [0, 0]
    // Unrounded so slow moves add up
    let poseDrag: { tilt: number, tip: number } | null = null
    let momentum = 0
    let spin: readonly [number, number] = [0, 0]

    const stopCoast = (): void => {
        if (momentum === 0) return
        momentum = 0
        host.spun()
    }

    const rest = (): void => {
        spin = [0, 0]
        host.rest()
    }

    const release = (): void => {
        if (stack.hasPointerCapture(pointerId)) stack.releasePointerCapture(pointerId)
        mode = null
        pointerId = -1
        dragVelocity = 0
        draggedLight = null
        host.showDragged(null)
    }

    stack.addEventListener('pointerdown', (e) => {
        if (mode !== null || e.button !== 0) return
        const uv = host.uvAt(e)
        if (!uv) return
        stack.setPointerCapture(e.pointerId)
        pointerId = e.pointerId
        const planet = host.planet()
        if (planet.solid ? planet.solid.covers(uv.x, uv.y) : Math.hypot(uv.x - 0.5, uv.y - 0.5) <= 0.5) {
            mode = 'spin'
            lastDrag = uv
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
        if (mode === null || e.pointerId !== pointerId) return
        // A context menu can swallow the release, so a move with nothing held ends the drag.
        if (e.buttons === 0) {
            endDrag(e, false)
            return
        }
        const uv = host.uvAt(e)
        if (!uv) return
        if (mode === 'light') {
            host.moveLight(draggedLight!, uv)
            return
        }
        const planet = host.planet()
        const now = e.timeStamp / 1000
        const dt = now - lastDragT
        if (planet.solid) {
            const [dx, dy] = [uv.x - lastDrag.x, uv.y - lastDrag.y]
            host.turnSolid(dx, dy)
            if (dt > 0) dragSpin = [blendFlick(dragSpin[0], dx / dt, MAX_FLICK_QUADS), blendFlick(dragSpin[1], dy / dt, MAX_FLICK_QUADS)]
        } else {
            const perTurn = planet.phasePerTurn?.()
            let dPhase = planet.dragPhase(lastDrag, uv)
            if (perTurn !== undefined && planet.spinPhase) {
                // Read every move, so a lock that lands mid-drag stops the pose there
                const held = host.poseHeld()
                if (held) poseDrag = null
                const shown = host.pose()
                // The grabbed surface's distance from the turning point, so it keeps pace with the pointer
                const radius = Math.abs(perTurn / (2 * Math.PI * planet.phasePerQuad()))
                const turned = trackball(poseDrag ?? shown, uv.x - lastDrag.x, uv.y - lastDrag.y, host.tipLimits(), radius)
                const next = held ? shown : { tilt: Math.round(turned.tilt) % 360, tip: Math.round(turned.tip) + 0 }
                dPhase = planet.spinPhase(lastDrag, uv, shown, next, turned.spin)
                if (!held) {
                    poseDrag = turned
                    host.setPose(next)
                }
            }
            host.turnPhase(dPhase)
            if (dt > 0) dragVelocity = blendFlick(dragVelocity, dPhase / dt, MAX_FLICK_QUADS * Math.abs(planet.phasePerQuad()))
        }
        host.spun()
        lastDrag = uv
        lastDragT = now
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
    stack.addEventListener('pointerup', (e) => { endDrag(e, true) })
    stack.addEventListener('pointercancel', (e) => { endDrag(e, false) })
    stack.addEventListener('lostpointercapture', (e) => { if (mode !== null) endDrag(e, false) })

    return {
        held: () => mode,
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
            release()
            stopCoast()
            spin = [0, 0]
        },
    }
}
