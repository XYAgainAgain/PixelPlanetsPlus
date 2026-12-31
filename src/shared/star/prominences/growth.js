import { createRng, deriveSeed } from '../../rng.js'
import { ease, mix } from './curve.js'

export const HOOP_ROOM = 1.18
export const ROPE_ROOM = 1.46
export const BREATH = 1.07
const TURN = 2 * Math.PI
const GOLDEN = 0.6180339887498949

const unit = ([x, y, z]) => {
    const long = Math.hypot(x, y, z) || 1
    return [x / long, y / long, z / long]
}
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

export const alongOf = (at, heading) => {
    const east = unit(Math.abs(at[1]) > 0.999 ? [1, 0, 0] : cross([0, 1, 0], at))
    const north = cross(at, east)
    const [c, s] = [Math.cos(heading), Math.sin(heading)]
    return [north[0] * c + east[0] * s, north[1] * c + east[1] * s, north[2] * c + east[2] * s]
}

const MOST_SITES = 36
const siteCount = (scale) => Math.min(MOST_SITES, Math.max(4, Math.round(15 / Math.pow(scale, 0.95))))
const stretch = (scale) => Math.pow(scale, 0.52)
export const thicknessOf = ({ scale, thickness }) => thickness ?? ease(1.1, 2.1, scale)
const presenceOf = (i, count, activity) => ease(0, 1, (activity * (count + 0.5) - i) / 1.4)

const rollSite = (seed, i, presence, activity, scale) => {
    const rng = createRng(deriveSeed(seed, 700 + i))
    const base = createRng(deriveSeed(seed, 699))
    // Golden steps around the star, in the two belts where ../spots.js puts its groups
    const around = (base.next() + i * GOLDEN + (rng.next() - 0.5) * 0.08) * TURN
    const late = i / (MOST_SITES - 1)
    const lat = (i % 2 === 0 ? 1 : -1) * (0.16 + 0.4 * ((base.next() + i * 0.7548776662466927) % 1) + late * mix(0.1, 0.8, rng.next()))
    const y = Math.sin(lat)
    const wide = Math.cos(lat)
    const flip = base.next() < 0.5 ? 0 : 1
    const roll = rng.next()
    const flame = i < 4 ? (i + flip) % 2 === 1 : roll < 0.45
    const size = (i === 0 ? 1.15 : 0.62 + 0.6 * Math.pow(rng.next(), 1.3)) * stretch(scale) * (0.78 + 0.3 * activity) * Math.sqrt(presence)
    const [tallRoll, wideRoll] = [rng.next(), rng.next()]
    const heading = (rng.next() - 0.5) * 1.7
    const salt = Math.floor(rng.next() * 4000)
    const rolls = Array.from({ length: 8 }, () => rng.next())
    const kind = flame ? 'flame' : rng.next() < 0.16 ? 'arcade' : 'arch'
    // Never taller than its feet are apart
    const arch = mix(0.17, 0.34, wideRoll)
    const [half, tall] = {
        flame: [mix(0.13, 0.19, wideRoll), mix(0.36, 0.5, tallRoll)],
        arch: [arch, 2 * arch * Math.min(1, mix(1, 0.36, wideRoll) + (tallRoll - 0.5) * 0.24)],
        arcade: [mix(0.32, 0.48, wideRoll), mix(0.17, 0.27, tallRoll)],
    }[kind]
    return {
        at: [Math.cos(around) * wide, y, Math.sin(around) * wide],
        heading,
        salt,
        kind,
        half: size * half,
        tall: size * tall,
        heat: mix(0.7, 1, presence),
        rolls,
    }
}

export const CORE = 1
const ASKEW = 0.2
export const rollEruption = (at, heading, salt, top) => {
    const rng = createRng(salt)
    return {
        at, along: alongOf(at, heading), askew: alongOf(at, heading + ASKEW), salt, top,
        rolls: Array.from({ length: 4 }, (_, i) => ({
            wide: mix(0.9, 1.1, rng.next()), lean: (rng.next() - 0.5) * 0.2, skew: (rng.next() - 0.5) * 0.7,
            bend: (rng.next() - 0.5) * (i === CORE ? 2.4 : 1), ripple: rng.next() * TURN, late: i === CORE ? 0 : 0.05 * (rng.next() - 0.5),
        })),
    }
}
export const eruptionTop = (top) => top * 1.14

const MOST_SEEDED = 7
const seededCount = (scale) => Math.min(MOST_SEEDED, Math.max(1, Math.round(5 / Math.pow(scale, 0.8))))
const seededTop = (activity, scale) => stretch(scale) * mix(0.4, 0.85, activity)

export const launchTop = (scale) => 0.95 * Math.min(1.25, Math.max(0.62, Math.pow(scale, 0.4)))

export const createGrowth = (knobs) => {
    const { seed, activity, scale } = knobs
    const room = mix(HOOP_ROOM, ROPE_ROOM, thicknessOf(knobs))
    const count = siteCount(scale)
    const sites = Array.from({ length: count }, (_, i) => presenceOf(i, count, activity))
        .flatMap((presence, i) => (presence > 0 ? [rollSite(seed, i, presence, activity, scale)] : []))
    const bursts = seededCount(scale)
    const eruptions = Array.from({ length: bursts }, (_, i) => {
        const rng = createRng(deriveSeed(seed, 900 + i))
        const { at, heading } = rollSite(seed, i, 1, activity, scale)
        const long = mix(0.15, 0.24, rng.next()) * Math.min(1.8, Math.max(0.7, Math.sqrt(scale)))
        const presence = presenceOf(i + 0.4, bursts, activity)
        return {
            from: ((0.13 + i * GOLDEN + rng.next() * 0.1) % 1) * (1 - long),
            long,
            presence,
            eruption: rollEruption(at, heading, 5000 + Math.floor(rng.next() * 4000), seededTop(activity, scale) * mix(0.7, 1, rng.next()) * presence),
        }
    }).filter(({ presence }) => presence > 0.02)
    return {
        sites,
        top: Math.max(0, ...sites.map(({ tall, kind }) => tall * BREATH * (kind === 'flame' ? 1 : room)), ...eruptions.map(({ eruption }) => eruptionTop(eruption.top))),
        erupt: (phase, draw) => {
            for (const { from, long, eruption } of eruptions) draw(eruption, (phase - from) / long)
        },
    }
}

export const launchReach = (scale) => eruptionTop(launchTop(scale))
export const prominenceReach = (knobs) => createGrowth(knobs).top
