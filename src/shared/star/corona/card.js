import { Fn, float, uniform, varying, vec3, vec4 } from 'three/tsl'
import { hostColor, hostCover } from '../../light.js'
import { spreadSeed } from '../../rng.js'
import { createCorona } from './band.js'
import { clockOf, writeColors } from './entry.js'
import { smoothTone } from './smooth.js'
import { createCoronaKnobs } from './source.js'

const COLORS = 12
// An eye this close to the ball or closer sees the edge at its feet
const CLOSEST = 1.0005

export const createCoronaUniforms = () => ({
    seed: uniform(1, 'uint'), time: { value: 0 }, samples: { value: 256 }, outline: uniform(0), oblate: uniform(1), swell: uniform(1),
    squash: { value: 1 }, tip: { value: 0 }, turn: { value: 0 }, grip: { value: 0 }, near: { value: 0 },
    knobs: createCoronaKnobs(),
    colors: Array.from({ length: COLORS }, () => uniform('vec3')),
    // The card's x, its y, and the way to the eye, before the squash
    across: uniform('vec3'), down: uniform('vec3'), toward: uniform('vec3'), far: uniform(10),
})

export const writeCorona = (c, entry, samples, phase, eye, turning = phase) => {
    const { settings: { seed, outline, squash }, corona: { reach, strength } } = entry
    const { beat, swell, time, turn: spun } = clockOf(entry, phase, turning)
    const [x, y, z] = [eye.x / swell, eye.y / squash / swell, eye.z / swell]
    const long = Math.hypot(x, y, z)
    const far = Math.max(long, CLOSEST)
    const [turn, tip] = [Math.atan2(-x, z), Math.asin(Math.min(1, Math.max(-1, -y / long)))]
    c.seed.value = spreadSeed(seed)
    c.time.value = time
    c.samples.value = Math.max(16, samples * swell)
    c.outline.value = outline
    c.oblate.value = squash
    c.swell.value = swell
    c.turn.value = turn
    c.tip.value = tip
    c.grip.value = turn - spun
    c.near.value = 1 / far
    c.far.value = far
    c.across.value.set(Math.cos(turn), 0, Math.sin(turn))
    c.down.value.set(-Math.sin(tip) * Math.sin(turn), Math.cos(tip), Math.sin(tip) * Math.cos(turn))
    c.toward.value.set(x / long, y / long, z / long)
    c.knobs.reach.value = Math.max(reach, 0.001)
    c.knobs.strength.value = strength
    c.knobs.pulse.value = 0.5 + 0.5 * beat
    writeColors(c.colors, entry.colors)
}

/* `lift` moves the card toward the eye, and it shrinks to cover the same part of the view */
const cardPoint = (c, level, lift) => {
    const edge = c.far.div(c.far.mul(c.far).sub(1.0).sqrt())
    const room = c.far.sub(1.0)
    const out = lift ? room.mul(0.5).min(c.outline.add(0.002)).add(1.0).toVar() : null
    const flat = level.mul(edge).mul(out ? c.far.sub(out).div(c.far) : 1.0).toVar()
    const at = c.across.mul(flat.x).add(c.down.mul(flat.y))
    return (out ? at.add(c.toward.mul(out)) : at).mul(vec3(1.0, c.oblate, 1.0)).mul(c.swell)
}

export const createCoronaCards = (c, corona) => {
    const bands = createCorona(c, c.knobs, corona, true)
    return [bands.behind, bands.front].map((band, i) => {
        const corner = varying(Fn(() => {
            const { level, edge, lap } = band.corner()
            return vec4(level, edge, lap)
        })())
        return {
            refresh: band.refresh,
            position: Fn(() => cardPoint(c, corner.xy, i === 1))(),
            color: Fn(() => {
                const out = vec4(0.0).toVar()
                band.visit({ level: corner.xy, edge: corner.z, lap: corner.w }, (place, paint, fade) => {
                    const { color, alpha } = smoothTone(paint(place), c.colors)
                    out.assign(vec4(color, fade ? alpha.mul(fade) : alpha))
                })
                return vec4(hostColor(out.xyz), hostCover(out.w))
            })(),
        }
    })
}
