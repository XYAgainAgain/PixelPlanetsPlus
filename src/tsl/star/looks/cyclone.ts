import type { Node } from 'three/webgpu'
import { If, Loop, abs, clamp, cos, cross, dot, float, fract, int, max, min, mix, normalize, sin, uint, vec3, vec4 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, hashCell, salted, swing } from '../noise'
import type { StarShared, SurfaceKnobs } from '../uniforms'
import { cellNoise } from './parts'

// TSL types max() for floats only
const intMax = max as unknown as (a: Node<'int'>, b: Node<'int'>) => Node<'int'>

/* fract closes the loop: sin(2πn) isn't 0 in single precision */
const turnOf = (u: StarShared, laps: number): NF => fract(u.phase.mul(u.churns)).mul(laps * 2 * Math.PI)

const path = (u: StarShared, laps: number, reach: number, start = 0): NV3 => {
    const angle = turnOf(u, laps).add(start).toVar()
    return vec3(sin(angle), cos(angle), sin(angle.add(2.1))).mul(reach)
}

/* 0–1 across `width` above the edge; unlike smoothstep, safe at any width */
const over = (value: NF, edge: NF | number, width: number): NF => clamp(value.sub(edge).div(width), 0.0, 1.0)

/* Fades an octave out as its cells shrink from 3.6 art pixels to 1.2 */
const resolved = (u: StarShared, frequency: NF): NF => over(u.pixels.div(frequency.mul(2.0)), 1.2, 2.4)

const EDDIES = 7

export const cyclone = (at: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const p = vec3(at).toVar()
    const eye = float(0.0).toVar()
    const core = float(0.0).toVar()
    const salt = salted(u, 301)
    const wander = [path(u, 1, 0.22).toVar(), path(u, -1, 0.22, 2.0).toVar()] as const
    for (let i = 0; i < EDDIES; i += 1) {
        const h = vec4(hashCell(vec3(i, 3, 11), salt) as unknown as Node<'vec4'>).toVar()
        // Golden-angle spiral
        const y = 1 - (2 * i + 1) / EDDIES
        const ring = Math.sqrt(1 - y * y)
        const angle = i * 2.39996
        const axis = normalize(vec3(Math.cos(angle) * ring, y * 0.85, Math.sin(angle) * ring).add(h.xyz.sub(0.5).mul(0.7)).add(wander[i % 2]!.mul(h.x))).toVar()
        const away = p.sub(axis).toVar()
        const reach = float(0.5).add(h.y.mul(0.35))
        const weight = max(float(1.0).sub(dot(away, away).div(reach.mul(reach))), 0.0).toVar()
        // Skips the trigonometry outside the eddy
        If(weight.greaterThan(0.0), () => {
            const twist = weight.mul(weight).mul(h.w).mul(h.z.mul(2.4).add(3.0)).toVar()
            const c = cos(twist)
            p.assign(p.mul(c).add(cross(axis, p).mul(sin(twist))).add(axis.mul(dot(axis, p).mul(float(1.0).sub(c)))))
        })
        const heart = over(weight, 0.8, 0.12)
        eye.addAssign(heart)
        core.addAssign(heart.mul(h.w))
    }

    const size = min(k.cells.mul(0.36).add(0.85), u.pixels.div(22.0)).toVar()
    const long = vec3(p.x, p.y.mul(2.7), p.z).mul(size).toVar()
    const warp = cellNoise(askew(long).mul(0.85).add(path(u, 1, 0.35)), salted(u, 302)).zyx.toVar()
    const flow = swing(askew(long.add(warp.mul(0.85))).add(path(u, -1, 0.3, 1.0)), salted(u, 303)).toVar()

    const one = path(u, 1, 0.32, 3.0).toVar()
    const two = path(u, -1, 0.32, 5.0).toVar()
    const place = askew(long.mul(1.5).add(warp.mul(1.35)).add(flow.mul(0.6))).toVar()
    const frequency = size.mul(3.2).toVar()
    const weight = float(0.55).toVar()
    const streak = float(0.0).toVar()
    const total = float(0.001).toVar()
    // One octave under the knob, because the folds double the detail
    Loop(intMax(k.octaves.sub(1), int(1)), ({ i }) => {
        const fold = float(1.0).sub(abs(swing(place.add(mix(one, two, float(i.mod(int(2))))), salted(u, 310).add(uint(i))))).toVar()
        const show = weight.mul(resolved(u, frequency)).toVar()
        streak.addAssign(fold.mul(fold).mul(fold).mul(show))
        total.addAssign(show)
        place.assign(askew(place).mul(2.25).add(warp.mul(0.7)).add(2.3))
        weight.mulAssign(0.55)
        frequency.mulAssign(2.25)
    })
    streak.divAssign(total)

    const tongue = warp.y.toVar()
    const bright = over(streak, 0.6, 0.12)
    const dark = over(float(0.34).sub(streak), 0.0, 0.1)
    const lane = over(float(0.1).sub(abs(flow.add(tongue.mul(0.3)))), 0.0, 0.05)
    const thread = over(streak, 0.43, 0.05).sub(over(streak, 0.56, 0.05))
    const body = float(0.52).add(flow.mul(0.22)).add(tongue.mul(float(0.18).add(k.patches.mul(0.6))))
        .add(streak.sub(0.5).mul(0.55)).add(bright.mul(0.14)).sub(dark.mul(0.08)).add(core.mul(0.3)).toVar()
    body.addAssign(max(float(0.34).sub(body), 0.0).mul(0.35))
    return clamp(body.add(k.threads.mul(thread.mul(0.34).add(lane.mul(0.36)).add(eye.mul(0.1)))), 0.0, 1.0)
}
