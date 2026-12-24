import type { Node } from 'three/webgpu'
import { Break, If, Loop, abs, dot, exp, float, fract, max, smoothstep, sqrt, vec2, vec3 } from 'three/tsl'
import type { NF, NV2, NV3 } from '../../common'
import { POLE } from '../pose'
import { MOST_EVENTS } from '../quakes'
import type { DeadShared, LookKnobs } from '../uniforms'

export { askew, drift, salted, swing } from '../../star/noise'
export { cellNoise, grain, slopedNoise } from '../../star/looks/parts'

/* Radians, `laps` whole rounds per churn */
export const beat = (u: DeadShared, laps: number, start = 0): NF => fract(u.phase.mul(u.churns).mul(laps)).mul(2 * Math.PI).add(start)

/* 0–2 */
export const chord = (a: NV3, b: NV3): NF => sqrt(max(float(2.0).sub(dot(a, b).mul(2.0)), 0.0))

/* 0–1, at both magnetic poles */
export const hotSpots = (at: NV3, k: LookKnobs): NF => {
    const near = float(1.0).sub(abs(dot(at, vec3(...POLE)))).toVar()
    const size = k.hot.mul(k.hot).mul(0.55).add(0.01).mul(float(1.8).div(k.cells)).toVar()
    return smoothstep(size.mul(0.45), size.mul(1.25), near).oneMinus().mul(smoothstep(0.0, 0.06, k.hot))
}

export const eachEvent = (u: DeadShared, body: (place: NV3, age: NF, power: NF) => void): void => {
    const range = { start: 0, end: MOST_EVENTS, type: 'int', condition: '<', name: 'event' } as { start: number, end: number, type: 'int' }
    If(u.eventCount.greaterThan(0), () => {
        Loop(range, (inputs) => {
            const { event } = inputs as unknown as { event: Node<'int'> }
            If(event.greaterThanEqual(u.eventCount), () => { Break() })
            const spot = u.events.element(event).toVar()
            body(spot.xyz, spot.w, u.powers.element(event).x)
        })
    })
}
/* x: the shake, strongest at the quake. y: the front running outward. Both 0–1. */
export const shockAt = (at: NV3, u: DeadShared): NV2 => {
    const out = vec2(0.0).toVar()
    eachEvent(u, (place, age, power) => {
        const far = chord(at, place).toVar()
        const front = far.sub(age.mul(2.2)).mul(6.0)
        out.assign(max(out, vec2(exp(far.mul(far).mul(-2.4)), exp(front.mul(front).negate())).mul(power)))
    })
    return out
}
export const ringAt = (at: NV3, u: DeadShared): NF => {
    const heat = float(0.0).toVar()
    eachEvent(u, (place, age, power) => {
        const gap = chord(at, place).sub(age.mul(2.3)).toVar()
        const tail = gap.mul(9.0).toVar()
        const echo = gap.add(0.34).mul(12.0).toVar()
        heat.addAssign(exp(tail.mul(tail).negate()).add(exp(echo.mul(echo).negate()).mul(0.45)).mul(power))
    })
    return heat
}
export const patchAt = (at: NV3, u: DeadShared): NF => {
    const heat = float(0.0).toVar()
    eachEvent(u, (place, age, power) => {
        const wide = age.mul(1.9).add(0.3).toVar()
        heat.addAssign(smoothstep(wide.mul(0.55), wide, chord(at, place)).oneMinus().mul(power))
    })
    return heat
}
