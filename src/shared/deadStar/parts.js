import { Break, If, Loop, abs, dot, exp, float, fract, max, smoothstep, sqrt, vec2, vec3 } from 'three/tsl'
import { POLE } from './numbers.js'
import { MOST_EVENTS } from './quakes.js'

export const beat = (time, laps, start = 0) => fract(time.mul(laps)).mul(2 * Math.PI).add(start)

export const chord = (a, b) => sqrt(max(float(2.0).sub(dot(a, b).mul(2.0)), 0.0))

export const hotSpots = (at, { hot, cells }) => {
    const near = float(1.0).sub(abs(dot(at, vec3(...POLE)))).toVar()
    const size = hot.mul(hot).mul(0.55).add(0.01).mul(float(1.8).div(cells)).toVar()
    return smoothstep(size.mul(0.45), size.mul(1.25), near).oneMinus().mul(smoothstep(0.0, 0.06, hot))
}

export const eachQuake = ({ events, powers, eventCount }, body) => {
    If(eventCount.greaterThan(0), () => {
        Loop({ start: 0, end: MOST_EVENTS, type: 'int', condition: '<', name: 'event' }, ({ event }) => {
            If(event.greaterThanEqual(eventCount), () => { Break() })
            const spot = events.element(event).toVar()
            body(spot.xyz, spot.w, powers.element(event).x)
        })
    })
}
export const shockAt = (at, quakes) => {
    const out = vec2(0.0).toVar()
    eachQuake(quakes, (place, age, power) => {
        const far = chord(at, place).toVar()
        const front = far.sub(age.mul(2.2)).mul(6.0)
        out.assign(max(out, vec2(exp(far.mul(far).mul(-2.4)), exp(front.mul(front).negate())).mul(power)))
    })
    return out
}
export const ringAt = (at, quakes) => {
    const heat = float(0.0).toVar()
    eachQuake(quakes, (place, age, power) => {
        const gap = chord(at, place).sub(age.mul(2.3)).toVar()
        const tail = gap.mul(9.0).toVar()
        const echo = gap.add(0.34).mul(12.0).toVar()
        heat.addAssign(exp(tail.mul(tail).negate()).add(exp(echo.mul(echo).negate()).mul(0.45)).mul(power))
    })
    return heat
}
export const patchAt = (at, quakes) => {
    const heat = float(0.0).toVar()
    eachQuake(quakes, (place, age, power) => {
        const wide = age.mul(1.9).add(0.3).toVar()
        heat.addAssign(smoothstep(wide.mul(0.55), wide, chord(at, place)).oneMinus().mul(power))
    })
    return heat
}
