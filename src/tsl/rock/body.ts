import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import { openRockClient, rockKey, type RockClient } from './builder'
import type { PlanetKnobs } from '../knobs'
import { dragTurn, poseToTurn, roundPose, tiltTurn, tumble, turnToPose, type Pose } from './pose'
import { createRockMesh, type AfterBuilds, type RockUniforms } from './surface'

export interface SolidBody {
    /* Nothing builds before ready() or a frame. */
    state: () => 'idle' | 'building' | 'ready' | 'failed'
    ready: () => Promise<void>
    /* Quad units, y down. Returns the nearest whole-degree pose, roll as Tilt; the exact turn stays until the next setKnobs. */
    drag: (dx: number, dy: number) => Pose
    covers: (x: number, y: number) => boolean
    revision: () => number
}

// Quad units
const GRAB_SLACK = 0.03

export const BUILD_ERROR = 'The asteroid could not be built. Reroll it, or reload the page.'

/* `tilt` is read at draw time. */
export const createRockBody = (u: RockUniforms, rootSeed: number, tilt: { readonly value: number }, afterBuilds?: AfterBuilds) => {
    const { mesh, setRock, freeVolume } = createRockMesh(u, afterBuilds)
    let client: RockClient | null = null
    let closed = false
    let spec = { seed: rootSeed, scale: 1, detail: 0, craters: 1 }
    let asked = ''
    let shown = ''
    let failed = ''
    let waiters: { resolve: () => void, reject: (reason: Error) => void }[] = []
    let axis: readonly [number, number, number] = [0, 1, 0]
    let pose: Pose = { roll: 0, pitch: 0, yaw: 0 }
    // Tilt stays out of it, so a still draws the same products whether its roll came from Tilt or not
    let turn = new Quaternion()
    // The whole attitude, Tilt included, while a drag holds it; `pose` mirrors it
    let held: Quaternion | null = null
    let phase = 0
    let revision = 0

    const settleWaiters = (settle: (waiter: typeof waiters[number]) => void): void => {
        const settled = waiters
        waiters = []
        settled.forEach(settle)
    }

    const ask = (): void => {
        const wanted = rockKey(spec)
        if (closed || wanted === asked) return
        asked = wanted
        failed = ''
        client ??= openRockClient((rock, built) => {
            const key = rockKey(built)
            // A late rock must not replace the wanted one
            if (closed || (shown === asked && key !== asked)) return
            setRock(rock, built.seed)
            revision += 1
            axis = rock.axis
            shown = key
            if (shown === asked) settleWaiters(({ resolve }) => { resolve() })
        }, (reason) => {
            console.error('The asteroid could not be built.', reason)
            failed = asked
            settleWaiters(({ reject }) => { reject(new Error(BUILD_ERROR)) })
        })
        client.request(spec)
    }

    const current = (): Quaternion => held ? tumble(held, axis, phase) : tumble(turn, axis, phase).premultiply(tiltTurn(tilt.value))

    // Tilt can change after the phase, so the turn settles here
    mesh.onBeforeRender = () => {
        u.turn.value.setFromMatrix4(new Matrix4().makeRotationFromQuaternion(current()))
        u.unturn.value.copy(u.turn.value).transpose()
    }

    const solid: SolidBody = {
        state: () => {
            const wanted = rockKey(spec)
            return shown === wanted ? 'ready' : failed === wanted ? 'failed' : asked === wanted ? 'building' : 'idle'
        },
        ready: () => {
            ask()
            if (solid.state() === 'ready') return Promise.resolve()
            if (solid.state() === 'failed') return Promise.reject(new Error(BUILD_ERROR))
            return new Promise((resolve, reject) => { waiters.push({ resolve, reject }) })
        },
        drag: (dx, dy) => {
            const last = held ? pose : { ...pose, roll: -tilt.value * 180 / Math.PI }
            held = (held ?? turn.clone().premultiply(tiltTurn(tilt.value))).premultiply(dragTurn(dx, dy)).normalize()
            pose = turnToPose(held, last)
            revision += 1
            return roundPose(pose)
        },
        covers: (x, y) => {
            const positions = mesh.geometry.getAttribute('position')
            const facing = current()
            const corner = new Vector3()
            for (let i = 0; i < positions.count; i += 1) {
                corner.fromBufferAttribute(positions, i).applyQuaternion(facing).multiplyScalar(u.fit.value)
                if (Math.hypot(corner.x - (x - 0.5), corner.y - (0.5 - y)) < GRAB_SLACK) return true
            }
            return false
        },
        revision: () => revision,
    }
    return {
        mesh,
        solid,
        reseed: (seed: number): void => { spec = { ...spec, seed } },
        setKnobs: ({ scale, detail, tip, pivot }: PlanetKnobs): void => {
            spec = { ...spec, scale, detail }
            u.grain.value = 0.16 * (detail + 2)
            pose = { roll: -tilt.value * 180 / Math.PI, pitch: tip, yaw: pivot }
            turn = poseToTurn({ ...pose, roll: 0 })
            held = null
        },
        setCraters: (craters: number): void => { spec = { ...spec, craters } },
        setPhase: (next: number): void => { phase = next - Math.floor(next) },
        ask,
        dispose: (): void => {
            closed = true
            client?.close()
            settleWaiters(({ reject }) => { reject(new Error('The asteroid was removed while it was being built.')) })
            freeVolume()
        },
    }
}
