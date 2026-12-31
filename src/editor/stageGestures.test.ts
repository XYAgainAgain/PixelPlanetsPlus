import { Vector3 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { STAGE_HEIGHT, bodyFrameCells, bodyFrameExtent, framingScale, liveFramingScale } from '../export/layout'
import { ATMOSPHERE_OVERHANG } from '../tsl/atmosphereSpec'
import { discTurns, surfaceX } from '../tsl/common'
import { HOST_RADIUS, defaultRing, standingRing } from '../tsl/ring/spec'
import { DEFAULT_KNOBS, RING_LIMITS, type PlanetKnobs } from '../tsl/settings'
import type { PlanetRuntime } from '../tsl/registry'
import { poseToTurn } from '../tsl/rock/pose'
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
    const body = { pose: { tilt: 0, tip: 0 }, held: false, disc: false, loose: false, limits: [-60, 60] as [number, number] }
    const handlers = new Map<string, (event: PointerEvent) => void>()
    const captured = new Set<number>()
    const calls = {
        turns: 0,
        phaseDelta: 0,
        lights: 0,
        commits: 0,
        rests: 0,
        spins: 0,
        dragged: [] as (number | null)[],
        poses: [] as { tilt: number, tip: number }[],
        pinchFactors: [] as number[],
        pinchEnds: 0,
        kept: 1,
        doubleTaps: [] as { x: number, y: number }[],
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
        pose: () => body.pose,
        poseHeld: () => body.held,
        turnsAsDisc: () => body.disc,
        tipLimits: () => body.limits,
        turnPhase: (delta) => { calls.turns += 1; calls.phaseDelta += delta },
        turnSolid: () => {},
        setPose: (pose) => { body.pose = pose; calls.poses.push(pose) },
        spun: () => { calls.spins += 1 },
        loose: () => body.loose,
        settle: (kept) => { calls.kept *= kept },
        rest: () => { calls.rests += 1 },
        pickLight: () => 7,
        moveLight: () => { calls.lights += 1 },
        showDragged: (id) => { calls.dragged.push(id) },
        commit: () => { calls.commits += 1 },
        doubleTap: (uv) => { calls.doubleTaps.push(uv) },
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
    return { gestures, fire, touch, calls, captured, setScale, body, planet }
}

// Its phase is degrees of Pivot.
const starStage = (uvScale = 1) => {
    const made = stage(uvScale)
    made.body.limits = [-90, 90]
    Object.assign(made.planet, {
        lights: undefined, star: { size: () => 1 }, phasePerTurn: () => 360, phasePerQuad: () => -360 / (2 * Math.PI * 0.42),
        spinPhase: (...[, , , , spin]: number[]) => -spin!,
    })
    const attitude = () => poseToTurn({ roll: made.body.pose.tilt, pitch: made.body.pose.tip, yaw: -made.calls.phaseDelta })
    const turned = (act: () => void): number => {
        const before = attitude()
        act()
        return before.angleTo(attitude()) * 180 / Math.PI
    }
    return { ...made, turned }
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
        expect(calls.commits + calls.rests).toBe(0)
        expect(gestures.held()).toBeNull()
        expect(captured.size).toBe(0)
    })

    it('drops a released flick', () => {
        const { gestures, fire, calls } = stage()
        fire('pointerdown', 0.5, 0.5, 0)
        fire('pointermove', 0.7, 0.5, 16)
        fire('pointerup', 0.7, 0.5, 20)
        expect(gestures.coasting()).toBe(true)
        const spins = calls.spins
        gestures.cancel()
        expect(gestures.coasting()).toBe(false)
        expect(calls.spins).toBe(spins + 1)
        gestures.cancel()
        expect(calls.spins).toBe(spins + 1)
        gestures.advance(0.016)
        expect([calls.commits, calls.rests]).toEqual([1, 0])
    })

    it('reads one steady pace from a steady hand at any frame rate, and none once it stops', () => {
        for (const rate of [60, 144, 240]) for (const updates of [30, 125]) {
            const { gestures, fire, body } = stage()
            body.held = true
            fire('pointerdown', 0.2, 0.5, 0)
            const paces: number[] = []
            let moves = 0
            for (let frame = 1; frame < rate * 1.5; frame += 1) {
                const now = frame / rate
                while ((moves + 1) / updates <= Math.min(now, 1)) {
                    moves += 1
                    fire('pointermove', 0.2 + moves / updates * 0.3, 0.5, moves / updates * 1000)
                }
                gestures.advance(1 / rate)
                paces.push(gestures.turnPace())
            }
            const steady = paces.slice(Math.ceil(rate * 0.2), rate - 1)
            expect(steady[0]).not.toBe(0)
            for (const pace of steady) expect(pace / steady[0]!).toBeCloseTo(1, 1)
            expect(paces.slice(Math.ceil(rate * 1.15)).every((pace) => pace === 0)).toBe(true)
        }
    })

    it('keeps the pose a slow or braking hand leaves, and coasts from a fast one', () => {
        // Quad widths moved in each 16 ms frame
        const release = (frames: number[]): boolean => {
            const { gestures, fire } = stage()
            let x = 0.2
            fire('pointerdown', x, 0.5, 0)
            frames.forEach((dx, i) => { fire('pointermove', x += dx, 0.5, (i + 1) * 16) })
            fire('pointerup', x, 0.5, frames.length * 16 + 4)
            return gestures.coasting()
        }
        expect(release(Array(20).fill(0.015))).toBe(false)
        expect(release([0.1, 0.1, 0.08, 0.04, 0.02, 0.01, 0.005, 0.005])).toBe(false)
        expect(release([0.01, 0.01, 0.01, 0.06, 0.08, 0.1, 0.1])).toBe(true)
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

    it('coasts the way the hand threw a tilted, tipped planet, and settles once at rest', () => {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7]] as const) {
            const { gestures, fire, calls, body } = stage()
            body.pose = { tilt: 40, tip: 25 }
            body.loose = true
            const attitude = () => poseToTurn({ roll: body.pose.tilt, pitch: body.pose.tip, yaw: -180 * calls.phaseDelta })
            // On screen, along and across the throw
            const moved = (turn: () => void): [number, number] => {
                const before = attitude().invert()
                turn()
                const { x, y } = new Vector3(0, 0, 1).applyQuaternion(before).applyQuaternion(attitude())
                return [x * dx - y * dy, x * dy + y * dx]
            }
            fire('pointerdown', 0.5, 0.5, 0)
            const drag = moved(() => { fire('pointermove', 0.5 + dx * 0.08, 0.5 + dy * 0.08, 16) })
            fire('pointerup', 0.5 + dx * 0.08, 0.5 + dy * 0.08, 20)
            expect([calls.commits, calls.rests]).toEqual([1, 0])
            const coast = moved(() => { for (let frame = 0; frame < 4; frame += 1) gestures.advance(0.016) })
            for (const [along, across] of [drag, coast]) {
                expect(along).toBeGreaterThan(0.05)
                expect(Math.abs(across / along)).toBeLessThan(0.15)
            }
            expect(calls.rests).toBe(0)
            for (let frame = 0; frame < 400; frame += 1) gestures.advance(0.016)
            expect(gestures.coasting()).toBe(false)
            expect([calls.commits, calls.rests, calls.kept]).toEqual([1, 1, 0])
        }
    })

    it('coasts a disc released at its center on the angular speed the hand had', () => {
        const { gestures, fire, calls, body, planet } = stage()
        body.disc = true
        planet.spinPhase = (from, to) => discTurns(from, to) * 2
        Object.assign(planet, { phasePerQuad: () => 2 / Math.PI })
        fire('pointerdown', 0.2, 0.4, 0)
        fire('pointermove', 0.3, 0.4, 16)
        fire('pointermove', 0.4, 0.4, 32)
        const thrown = calls.phaseDelta / 0.032
        fire('pointermove', 0.55, 0.52, 48)
        fire('pointermove', 0.5, 0.5, 64)
        fire('pointerup', 0.5, 0.5, 68)
        const { phaseDelta } = calls
        gestures.advance(0.016)
        const coast = (calls.phaseDelta - phaseDelta) / 0.016
        expect(coast / thrown).toBeGreaterThan(0.2)
        expect(coast / thrown).toBeLessThan(1)
        for (let frame = 0; frame < 400; frame += 1) gestures.advance(0.016)
        expect(gestures.coasting()).toBe(false)
        expect([calls.commits, calls.rests]).toEqual([1, 1])
    })

    it('stops a coast at the tip limit without swinging the tilt', () => {
        const { gestures, fire, calls, body } = stage()
        body.pose = { tilt: 5, tip: 40 }
        fire('pointerdown', 0.5, 0.5, 0)
        fire('pointermove', 0.5, 0.58, 16)
        fire('pointerup', 0.5, 0.58, 20)
        for (let frame = 0; frame < 400; frame += 1) gestures.advance(0.016)
        expect(Math.max(...calls.poses.map(({ tip }) => tip))).toBe(60)
        expect(body.pose.tip).toBeGreaterThan(50)
        expect(Math.abs(body.pose.tilt - 5)).toBeLessThan(45)
        expect(gestures.coasting()).toBe(false)

        const polar = stage()
        polar.body.limits = [-90, 90]
        polar.body.pose = { tilt: 0, tip: 60 }
        polar.fire('pointerdown', 0.5, 0.4, 0)
        polar.fire('pointermove', 0.505, 0.7, 16)
        expect(polar.body.pose.tip).toBe(90)
        const { tilt } = polar.body.pose
        polar.fire('pointerup', 0.505, 0.7, 20)
        polar.gestures.advance(0.016)
        expect(polar.body.pose.tilt).toBe(tilt)

        for (const [tip, dy, stops] of [[80, 0.05, true], [88, -0.05, false]] as const) {
            const near = stage()
            near.body.limits = [-90, 90]
            near.body.pose = { tilt: 12, tip }
            near.fire('pointerdown', 0.5, 0.5, 0)
            near.fire('pointermove', 0.505, 0.5 + dy, 16)
            const released = near.body.pose.tilt
            near.fire('pointerup', 0.505, 0.5 + dy, 20)
            for (let frame = 0; frame < 5; frame += 1) near.gestures.advance(0.016)
            expect(near.gestures.coasting()).toBe(!stops)
            if (stops) expect(Math.abs(near.body.pose.tilt - released)).toBeLessThan(10)
        }
    })

    it('coasts a locked body on the phase speed its surface had under the hand', () => {
        const { gestures, fire, calls, body, planet } = stage()
        body.held = true
        body.pose = { tilt: 0, tip: 45 }
        planet.spinPhase = (from, to, before, after) => surfaceX(from, 0, before.tip * Math.PI / 180) - surfaceX(to, 0, after.tip * Math.PI / 180)
        fire('pointerdown', 0.5, 0.45, 0)
        fire('pointermove', 0.6, 0.5, 16)
        const thrown = calls.phaseDelta
        fire('pointerup', 0.6, 0.5, 20)
        gestures.advance(0.016)
        const inner = (calls.phaseDelta - thrown) / thrown
        expect(inner).toBeGreaterThan(0.4)
        expect(inner).toBeLessThan(1)

        const rim = stage()
        rim.body.held = true
        rim.body.pose = { tilt: 0, tip: 45 }
        rim.planet.spinPhase = planet.spinPhase
        rim.fire('pointerdown', 0.87, 0.65, 0)
        rim.fire('pointermove', 0.97, 0.7, 16)
        const dragged = rim.calls.phaseDelta
        rim.fire('pointerup', 0.97, 0.7, 20)
        rim.gestures.advance(0.016)
        const share = (rim.calls.phaseDelta - dragged) / dragged
        expect(share).toBeGreaterThan(0)
        expect(share).toBeLessThan(inner)
    })

    it('coasts on spin alone once the pose locks, and never drags an old pose back', () => {
        const throwIt = () => {
            const thrown = stage()
            thrown.body.limits = [-90, 90]
            thrown.body.pose = { tilt: 0, tip: 80 }
            thrown.fire('pointerdown', 0.5, 0.5, 0)
            thrown.fire('pointermove', 0.53, 0.5, 16)
            thrown.fire('pointerup', 0.53, 0.5, 20)
            thrown.gestures.advance(0.016)
            return thrown
        }
        const locked = throwIt()
        locked.body.held = true
        const { pose } = locked.body
        const { phaseDelta } = locked.calls
        locked.gestures.advance(0.016)
        expect(locked.body.pose).toBe(pose)
        const free = throwIt()
        free.gestures.advance(0.016)
        const kept = (locked.calls.phaseDelta - phaseDelta) / (free.calls.phaseDelta - phaseDelta)
        expect(kept).toBeGreaterThan(0.8)
        expect(kept).toBeLessThan(1.25)
        expect(locked.gestures.coasting()).toBe(true)

        const moved = throwIt()
        moved.body.pose = { tilt: 100, tip: -10 }
        moved.gestures.advance(0.016)
        expect(moved.body.pose).toEqual({ tilt: 100, tip: -10 })
        expect(moved.gestures.coasting()).toBe(false)
        expect(moved.calls.rests).toBe(1)
    })

    it('turns a star from empty space, where a planet moves its light', () => {
        for (const [made, held] of [[starStage(200), 'spin'], [stage(200), 'light']] as const) {
            made.fire('pointerdown', 300, 100, 0)
            made.fire('pointermove', 320, 100, 16)
            expect(made.gestures.held()).toBe(held)
            made.fire('pointerup', 320, 100, 200)
            made.touch('pointerdown', 1, 300, 100, 300)
            made.touch('pointermove', 1, 320, 100, 300 + TOUCH_GRACE_MS)
            expect(made.gestures.held()).toBe(held)
            expect(made.calls.turns > 0).toBe(held === 'spin')
        }
    })

    it('rolls a star over the pole in a drag, a replayed swipe, and a coast', () => {
        const degrees = (quads: number): number => quads / 0.42 * 180 / Math.PI
        const mouse = starStage()
        mouse.body.pose = { tilt: 20, tip: 70 }
        mouse.fire('pointerdown', 0.5, 0.2, 0)
        const dragged = mouse.turned(() => { for (let i = 1; i <= 10; i += 1) mouse.fire('pointermove', 0.5, 0.2 + i * 0.04, i * 16) })
        expect(Math.abs(dragged - degrees(0.4))).toBeLessThan(1.5)
        expect(mouse.body.pose.tilt).toBeGreaterThan(150)

        const swipe = starStage(200)
        swipe.body.pose = { tilt: 0, tip: 80 }
        swipe.touch('pointerdown', 1, 100, 60, 0)
        for (let i = 1; i <= 4; i += 1) swipe.touch('pointermove', 1, 100, 60 + i * 12, i * 16)
        expect(swipe.calls.turns).toBe(0)
        const swiped = swipe.turned(() => { swipe.touch('pointerup', 1, 100, 108, 68) })
        expect(Math.abs(swiped - degrees(0.24))).toBeLessThan(1.5)
        expect(swipe.body.pose.tilt).toBe(180)

        const coast = starStage()
        coast.body.pose = { tilt: 0, tip: 70 }
        coast.fire('pointerdown', 0.5, 0.4, 0)
        coast.fire('pointermove', 0.5, 0.48, 16)
        coast.fire('pointerup', 0.5, 0.48, 20)
        expect(coast.body.pose.tilt).toBe(0)
        for (let frame = 0; frame < 20 && coast.body.pose.tilt === 0; frame += 1) coast.gestures.advance(0.016)
        expect(coast.body.pose.tilt).toBe(180)
        expect(coast.gestures.coasting()).toBe(true)
        const { pose } = coast.body
        coast.body.held = true
        expect(coast.turned(() => { coast.gestures.advance(0.016) })).toBeLessThan(1)
        expect(coast.body.pose).toBe(pose)
    })

    it('turns a locked star about its axis alone, in a swipe and a coast', () => {
        const { gestures, touch, calls, body } = starStage(200)
        body.held = true
        const { pose } = body
        touch('pointerdown', 1, 100, 100, 0)
        touch('pointermove', 1, 116, 110, 16)
        touch('pointerup', 1, 116, 110, 20)
        const swiped = calls.phaseDelta
        expect(swiped).toBeCloseTo(-0.08 / 0.42 * 180 / Math.PI, 6)
        gestures.advance(0.016)
        expect(calls.phaseDelta).toBeLessThan(swiped)
        const [x, y] = gestures.pace()
        expect(x).toBeGreaterThan(0)
        expect(y).toBe(0)
        for (let frame = 0; frame < 400; frame += 1) gestures.advance(0.016)
        expect(gestures.coasting()).toBe(false)
        expect(body.pose).toBe(pose)
    })

    it('reads a double tap from a finger or a mouse, and nothing else', () => {
        type Tap = readonly [x: number, down: number, up: number, slid?: number]
        for (const kind of ['touch', 'mouse'] as const) {
            const taps = (...list: Tap[]) => {
                const { touch, fire, calls } = starStage(200)
                const send = (type: string, x: number, ms: number): void => { if (kind === 'touch') touch(type, 1, x, 100, ms); else fire(type, x, 100, ms) }
                for (const [x, down, up, slid = 0] of list) {
                    send('pointerdown', x, down)
                    // Out and back, so it lifts where it landed
                    if (slid) for (const at of [x + slid, x]) send('pointermove', at, down + 10)
                    send('pointerup', x, up)
                }
                return calls.doubleTaps
            }
            expect(taps([300, 0, 40], [310, 200, 240])).toEqual([{ x: 1.55, y: 0.5 }])
            expect(taps([300, 0, 40, 5], [300, 200, 240, 5])).toHaveLength(1)
            expect(taps([300, 0, 40], [300, 200, 240, 12])).toEqual([])
            expect(taps([300, 0, 40, 12], [300, 200, 240])).toEqual([])
            expect(taps([300, 0, 40], [300, 380, 400])).toEqual([])
            expect(taps([300, 0, 40], [330, 200, 240])).toEqual([])
            const third: Tap[] = [[300, 0, 40], [300, 100, 140], [300, 200, 240]]
            expect(taps(...third)).toHaveLength(1)
            expect(taps(...third, [300, 300, 340])).toHaveLength(2)
        }

        const { touch, calls } = starStage(200)
        touch('pointerdown', 1, 100, 100, 0)
        touch('pointerup', 1, 100, 100, 30)
        touch('pointerdown', 1, 100, 100, 60)
        touch('pointerdown', 2, 110, 100, 70)
        touch('pointerup', 2, 110, 100, 100)
        touch('pointerup', 1, 100, 100, 110)
        touch('pointerdown', 1, 100, 100, 150)
        touch('pointerup', 1, 100, 100, 180)
        expect(calls.doubleTaps).toEqual([])
    })

    it('gives the pace of the hand and the coast, and none at rest', () => {
        const { gestures, fire } = starStage()
        expect(gestures.pace()).toEqual([0, 0])
        fire('pointerdown', 0.3, 0.5, 0)
        fire('pointermove', 0.32, 0.51, 10)
        expect(gestures.pace()[0]).toBeCloseTo(4, 6)
        expect(gestures.pace()[1]).toBeCloseTo(2, 6)
        fire('pointermove', 0.36, 0.51, 20)
        expect(gestures.pace()[0]).toBeCloseTo(6, 6)
        gestures.advance(0.06)
        expect(gestures.pace()[0]).toBeCloseTo(6, 6)
        gestures.advance(0.06)
        expect(gestures.pace()).toEqual([0, 0])
        fire('pointermove', 0.5, 0.51, 160)
        expect(gestures.pace()[0]).toBeCloseTo(2, 6)
        fire('pointermove', 1.5, 0.51, 170)
        expect(gestures.pace()[0]).toBeCloseTo((2 + 10.5) / 2, 6)
        fire('pointerup', 1.5, 0.51, 172)
        const [thrown] = gestures.pace()
        expect(thrown).toBeCloseTo(7.5, 6)
        gestures.advance(0.016)
        expect(gestures.pace()[0] / thrown).toBeCloseTo(Math.exp(-0.016 / 0.3), 6)
        for (let frame = 0; frame < 400; frame += 1) gestures.advance(0.016)
        expect(gestures.pace()).toEqual([0, 0])
    })

    it('zooms on a two-finger pinch without moving a light or turning the planet', () => {
        const { gestures, touch, calls, captured } = stage(200)
        touch('pointerdown', 10, 260, 100, 0)
        touch('pointermove', 10, 272, 100, 24)
        touch('pointerdown', 11, 160, 100, 40)
        expect(gestures.pinching()).toBe(true)
        touch('pointermove', 10, 322, 100, 56)
        expect(calls.pinchFactors).toHaveLength(1)
        expect(calls.pinchFactors[0]).toBeCloseTo(162 / 112, 5)
        touch('pointerup', 11, 160, 100, 72)
        touch('pointermove', 10, 360, 100, 190)
        expect(gestures.pinching()).toBe(true)
        expect(calls.pinchEnds).toBe(0)
        touch('pointerup', 10, 360, 100, 200)
        expect(gestures.pinching()).toBe(false)
        expect(calls.pinchEnds).toBe(1)
        expect(calls.turns + calls.lights + calls.poses.length + calls.commits).toBe(0)
        expect(captured.size).toBe(0)
        touch('pointerdown', 20, 100, 100, 300)
        touch('pointermove', 20, 115, 115, 330)
        touch('pointerdown', 21, 180, 100, 350)
        touch('pointerup', 20, 115, 115, 370)
        touch('pointerup', 21, 180, 100, 380)
        expect(calls.turns + calls.lights + calls.poses.length + calls.commits + calls.rests).toBe(0)
        touch('pointerdown', 30, 100, 100, 400)
        touch('pointerdown', 31, 180, 100, 410)
        const { pinchEnds } = calls
        gestures.cancel()
        expect(calls.pinchEnds).toBe(pinchEnds + 1)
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
        expect(calls.turns).toBe(2)
        touch('pointerup', 1, 140, 100, TOUCH_GRACE_MS + 20)
        expect(gestures.held()).toBeNull()
        touch('pointerdown', 4, 100, 100, 200)
        touch('pointermove', 4, 130, 100, 220)
        touch('pointerup', 4, 130, 100, 230)
        expect(calls.turns).toBe(3)
        touch('pointerdown', 5, 60, 100, 240)
        touch('pointermove', 5, 150, 100, 275)
        touch('pointermove', 5, 90, 100, 305)
        touch('pointerup', 5, 90, 100, 310)
        const { phaseDelta } = calls
        gestures.advance(0.016)
        expect(calls.phaseDelta - phaseDelta).toBeGreaterThan(0.01)
        gestures.stopSpin()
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
        setScale(400)
        fire('pointermove', 160, 100, 16)
        fire('pointerup', 160, 100, 20)
        expect(calls.turns).toBe(0)
        expect(calls.phaseDelta).toBe(0)
        expect(calls.poses).toEqual([])
        expect(gestures.coasting()).toBe(false)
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
        const ringless = liveFramingScale(PLANETS.terranWet, 1.5, DEFAULT_KNOBS, 1)
        const ringed = liveFramingScale(PLANETS.terranWet, 1.5, { ...DEFAULT_KNOBS, rings: [standingRing()] }, 1)
        const wideRing = { ...standingRing(), style: 'dust' as const, distance: RING_LIMITS.distance[1], width: RING_LIMITS.width[1], thickness: 1 }
        const wide = liveFramingScale(PLANETS.terranWet, 1.5, { ...DEFAULT_KNOBS, rings: [wideRing] }, 1)
        expect(ringed).toBe(ringless)
        expect(wide).toBe(ringless)
        expect(framingScale(PLANETS.terranWet, 1.5, { ...DEFAULT_KNOBS, rings: [wideRing] }, undefined, 1)).toBeLessThan(ringless)
    })

    it('sizes minimum zoom to fit the whole ring across wide rings and portrait stages', () => {
        const wideRing = { ...standingRing(), style: 'dust' as const, distance: RING_LIMITS.distance[1], width: RING_LIMITS.width[1], thickness: 1 }
        const knobs = { ...DEFAULT_KNOBS, rings: [wideRing] }
        const extent = bodyFrameExtent(PLANETS.terranWet, 100, knobs, 1)
        for (const aspect of [1.6, 1, 0.5]) {
            const baseScale = liveFramingScale(PLANETS.terranWet, aspect, knobs, 1)
            const [min, max] = zoomBounds(extent, baseScale, aspect)
            expect(min).toBeLessThan(MIN_ZOOM_FLOOR)
            expect(extent * baseScale * min).toBeCloseTo(STAGE_HEIGHT * Math.min(1, aspect), 6)
            expect(max).toBe(MAX_ZOOM)
        }
        const plainExtent = bodyFrameExtent(PLANETS.islands, 100, DEFAULT_KNOBS, 1)
        const plainBase = liveFramingScale(PLANETS.islands, 1.5, DEFAULT_KNOBS, 1)
        expect(fitTargetZoom(plainExtent, plainBase, 1.5)).toBeGreaterThan(DEFAULT_ZOOM)
        expect(zoomBounds(plainExtent, plainBase, 1.5)).toEqual([MIN_ZOOM_FLOOR, MAX_ZOOM])
    })

    it('snaps settled zoom to whole device pixels when close without clipping the lower stop', () => {
        const extent = bodyFrameExtent(PLANETS.islands, 100, DEFAULT_KNOBS, 1)
        const baseScale = liveFramingScale(PLANETS.islands, 1.25, DEFAULT_KNOBS, 1)
        const frameCells = bodyFrameCells(PLANETS.islands, 100, DEFAULT_KNOBS, 1)
        const basePx = devicePxPerTexel(extent, baseScale, frameCells, 800)
        const bounds = zoomBounds(extent, baseScale, 1.25, basePx)
        const nearSix = 6.12 / basePx
        const snapped = snapZoomToDevicePixels(nearSix, bounds, basePx)
        expect(snapped * basePx).toBeCloseTo(6, 6)
        expect(Math.abs(effectiveMaxZoom(MAX_ZOOM, basePx) / MAX_ZOOM - 1)).toBeLessThanOrEqual(0.08)
        expect(bounds[1] * basePx).toBeCloseTo(Math.round(bounds[1] * basePx), 6)
        const denseCells = bodyFrameCells(PLANETS.islands, 1024, DEFAULT_KNOBS, 1)
        const denseBasePx = devicePxPerTexel(bodyFrameExtent(PLANETS.islands, 1024, DEFAULT_KNOBS, 1), baseScale, denseCells, 800)
        expect(snapZoomToDevicePixels(1, [MIN_ZOOM_FLOOR, MAX_ZOOM], denseBasePx)).toBe(1)
        expect(snapZoomToDevicePixels(bounds[0], bounds, basePx)).toBe(bounds[0])
        expect(resnapSettledZoom(DEFAULT_ZOOM, bounds, basePx, true)).toBe(DEFAULT_ZOOM)
        let bufferHeight = 800
        let pixels = 100
        let resting = true
        const controller = createStageZoom({
            metrics: () => {
                const cells = bodyFrameCells(PLANETS.islands, pixels, DEFAULT_KNOBS, 1)
                return {
                    extent: bodyFrameExtent(PLANETS.islands, pixels, DEFAULT_KNOBS, 1),
                    baseScale: liveFramingScale(PLANETS.islands, 1.25, DEFAULT_KNOBS, 1),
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
        const resizedBasePx = devicePxPerTexel(bodyFrameExtent(PLANETS.islands, pixels, DEFAULT_KNOBS, 1), baseScale, frameCells, bufferHeight)
        expect(controller.current() * resizedBasePx).toBeCloseTo(Math.round(controller.current() * resizedBasePx), 6)
        pixels = 128
        controller.syncMetrics()
        const editedCells = bodyFrameCells(PLANETS.islands, pixels, DEFAULT_KNOBS, 1)
        const editedBasePx = devicePxPerTexel(bodyFrameExtent(PLANETS.islands, pixels, DEFAULT_KNOBS, 1), baseScale, editedCells, bufferHeight)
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
            const extent = bodyFrameExtent(PLANETS.terranWet, 100, knobs, 1)
            const baseScale = liveFramingScale(PLANETS.terranWet, stageAspect, knobs, 1)
            const frameCells = bodyFrameCells(PLANETS.terranWet, 100, knobs, 1)
            const basePx = devicePxPerTexel(extent, baseScale, frameCells, 800)
            const bounds = zoomBounds(extent, baseScale, stageAspect, basePx)
            const half = visibleSceneHalfExtents(PLANETS.terranWet, 100, knobs, tilt, undefined, 1)
            return clampZoom(fitSceneZoom(half, baseScale, stageAspect), bounds)
        }
        const controller = createStageZoom({
            metrics: () => {
                const cells = bodyFrameCells(PLANETS.terranWet, 100, knobs, 1)
                return {
                    extent: bodyFrameExtent(PLANETS.terranWet, 100, knobs, 1),
                    baseScale: liveFramingScale(PLANETS.terranWet, stageAspect, knobs, 1),
                    stageAspect,
                    frameCells: cells,
                    bufferHeight: 800,
                    fitHalf: visibleSceneHalfExtents(PLANETS.terranWet, 100, knobs, tilt, undefined, 1),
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

        const flatRing = { ...defaultRing(), equatorial: true, thickness: 0, distance: 0.3, width: 1.0 }
        const flatKnobs: PlanetKnobs = { ...DEFAULT_KNOBS, tip: 17, rings: [flatRing] }
        const aspect = 1680 / 1125
        const flatExtent = bodyFrameExtent(PLANETS.islands, 100, flatKnobs, 1)
        const flatBase = liveFramingScale(PLANETS.islands, aspect, flatKnobs, 1)
        const flatHalf = visibleSceneHalfExtents(PLANETS.islands, 100, flatKnobs, 20, undefined, 1)
        const flatFit = fitSceneZoom(flatHalf, flatBase, aspect, FIT_STAGE_FILL)
        const squareFit = fitTargetZoom(flatExtent, flatBase, aspect)
        expect(flatHalf.y).toBeLessThan(flatHalf.x)
        expect(flatFit).toBeGreaterThan(squareFit)
        expect(visibleSceneHalfExtents(PLANETS.islands, 100, DEFAULT_KNOBS, undefined, undefined, 1)).toEqual({
            x: HOST_RADIUS + ATMOSPHERE_OVERHANG,
            y: HOST_RADIUS + ATMOSPHERE_OVERHANG,
        })
        expect(visibleSceneHalfExtents(PLANETS.islands, 100, { ...DEFAULT_KNOBS, atmosphere: false }, undefined, undefined, 1)).toEqual({
            x: HOST_RADIUS,
            y: HOST_RADIUS,
        })
        const legacy = PLANETS.legacyRingedGasGiant
        expect(visibleSceneHalfExtents(legacy, 100, DEFAULT_KNOBS, undefined, undefined, 1)).toEqual({ x: 1.5, y: 1.5 })
        const ringHidden = visibleSceneHalfExtents(legacy, 100, DEFAULT_KNOBS, 0, (index) => legacy.layers[index]?.node !== 'Ring', 1)
        expect(ringHidden).toEqual({ x: HOST_RADIUS, y: HOST_RADIUS })
        expect(visibleSceneHalfExtents(legacy, 100, DEFAULT_KNOBS, 0, () => false, 1)).toEqual(ringHidden)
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
        const baseScale = liveFramingScale(PLANETS.terranWet, aspect, DEFAULT_KNOBS, 1)
        const px1 = planetScaleOnStage(rect, baseScale, 1, aspect)
        const px8 = planetScaleOnStage(rect, baseScale, 8, aspect)
        const pxSmall = planetScaleOnStage(rect, baseScale, 0.1, aspect)
        expect(px1.x).toBeCloseTo(px1.y, 6)
        expect(px8.x).toBeCloseTo(px1.x * 8, 6)
        expect(px8.y).toBeCloseTo(px1.y * 8, 6)
        const at1 = pointerToBodyUv(850, 400, rect, px1)!
        const at8 = pointerToBodyUv(850, 400, rect, px8)!
        expect(isOnPlanetDisc(at1)).toBe(false)
        expect(isOnPlanetDisc(at8)).toBe(true)
        const d1 = pointerToBodyUv(580, 400, rect, px1)!.x - pointerToBodyUv(500, 400, rect, px1)!.x
        const d8 = pointerToBodyUv(580, 400, rect, px8)!.x - pointerToBodyUv(500, 400, rect, px8)!.x
        expect(d8).toBeCloseTo(d1 / 8, 6)
        // Blitted at 1:1, then stretched to 1200×800
        const stretched = planetScaleOnStage({ width: 1200, height: 800 }, liveFramingScale(PLANETS.terranWet, 1, DEFAULT_KNOBS, 1), 1, 1)
        expect(stretched.x).toBeCloseTo(stretched.y * 1.5, 6)
        expect(isOnPlanetDisc(pointerToBodyUv(600 + stretched.x * 0.49, 400, { left: 0, top: 0, width: 1200, height: 800 }, stretched)!)).toBe(true)
        expect(isOnPlanetDisc(pointerToBodyUv(600, 400 + stretched.y * 0.51, { left: 0, top: 0, width: 1200, height: 800 }, stretched)!)).toBe(false)
        const far = [3, 0] as const
        expect(clampBodyLocalToStage(far, rect, px1)[0]).toBeLessThan(1.5)
        expect(clampBodyLocalToStage(far, rect, pxSmall)[0]).toBe(3)
    })
})
