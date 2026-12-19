import { describe, expect, it } from 'vitest'
import type { PlanetRuntime } from '../tsl/registry'
import { setupStageGestures, type StageGestureHost } from './stageGestures'

const stage = () => {
    const handlers = new Map<string, (event: PointerEvent) => void>()
    const captured = new Set<number>()
    const calls = { turns: 0, lights: 0, commits: 0, spins: 0, dragged: [] as (number | null)[], poses: [] as { tilt: number, tip: number }[] }
    const planet = { lights: {}, phaseRate: 0.01, phasePerQuad: () => 1, phasePerTurn: () => 2, spinPhase: (...[, , , , spin]: number[]) => -spin / 180, dragPhase: (from: { x: number }, to: { x: number }) => to.x - from.x } as unknown as PlanetRuntime
    const host: StageGestureHost = {
        stack: {
            addEventListener: (type: string, handler: (event: PointerEvent) => void) => { handlers.set(type, handler) },
            setPointerCapture: (id: number) => { captured.add(id) },
            releasePointerCapture: (id: number) => { captured.delete(id) },
            hasPointerCapture: (id: number) => captured.has(id),
        } as unknown as StageGestureHost['stack'],
        planet: () => planet,
        uvAt: ({ clientX, clientY }) => ({ x: clientX, y: clientY }),
        pose: () => ({ tilt: 0, tip: 0 }),
        poseHeld: () => false,
        tipLimits: () => [-60, 60],
        turnPhase: () => { calls.turns += 1 },
        turnSolid: () => {},
        setPose: (pose) => { calls.poses.push(pose) },
        spun: () => { calls.spins += 1 },
        rest: () => {},
        pickLight: () => 7,
        moveLight: () => { calls.lights += 1 },
        showDragged: (id) => { calls.dragged.push(id) },
        commit: () => { calls.commits += 1 },
    }
    const gestures = setupStageGestures(host)
    const fire = (type: string, x: number, y: number, ms: number, button = 0): void => {
        handlers.get(type)!({ pointerId: 1, clientX: x, clientY: y, timeStamp: ms, button, buttons: 1 << button } as PointerEvent)
    }
    return { gestures, fire, calls, captured }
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
})
