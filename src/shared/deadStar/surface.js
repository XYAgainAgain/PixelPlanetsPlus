import { If, clamp, dot, max, mix, normalize, smoothstep, uniform, uniformArray, vec3 } from 'three/tsl'
import { hostColor } from '../light.js'
import { spreadSeed } from '../rng.js'
import { fraction, loopOf, octavesFor, turnOf } from '../star/numbers.js'
import { seenOnBall } from './bending.js'
import { dwarfHeat, neutronHeat } from './heat.js'
import { MOST_EVENTS, seededQuakes, writeQuakes } from './quakes.js'

const TAU = 2 * Math.PI
// Places in an entry's colors
const RAMP = 6
const SCAR = 6
const CRACK = 10
const COLORS = 14
// No pixel grid hides a smooth star's finest noise, so that noise is this much coarser
const NOISE_SHARE = 0.5
// Color steps a star cools by at its very edge, past the limb it has
const COOLER = 0.9
const DWARF_GLOW = 0.6
// An eye this close to the ball or closer sees the edge at its feet
const CLOSEST = 1.0005

// uniform() makes a Vector4 from a type's name, which spares the import from three/webgpu
const vectors = (count) => uniformArray(Array.from({ length: count }, () => uniform('vec4').value), 'vec4')
const palette = (count) => Array.from({ length: count }, () => uniform('vec3'))

export const createDeadUniforms = (looks) => ({
    looks, rows: Object.fromEntries(Object.entries(looks).map(([part, look]) => [part, look?.rows ? vectors(look.rows) : null])),
    seed: uniform(1, 'uint'), samples: uniform(256), time: uniform(0), eye: uniform('vec3'), viewer: uniform('vec3'),
    cells: uniform(3), octaves: uniform(4, 'int'), hot: uniform(0), grown: uniform(0), open: uniform(0),
    contrast: uniform(1), warmth: uniform(0), limb: uniform(0), bend: uniform(1), ripples: uniform(0), twoFaced: uniform(0), scars: uniform(0),
    events: vectors(MOST_EVENTS), powers: vectors(MOST_EVENTS), eventCount: uniform(0, 'int'),
    colors: palette(COLORS), second: palette(RAMP),
    // The glow's, and its card's x, y, and distance
    strength: uniform(0), gain: uniform(1), reach: uniform(0.4), across: uniform('vec3'), down: uniform('vec3'), far: uniform(10),
})

// The entry counts in cycles a second, and numbers.js counts in cycles a minute
const clocksOf = ({ settings: { spin, churn } }) => ({ rotation: spin * 60, churn: churn * 60 })
export const deadLoop = (entry) => loopOf(clocksOf(entry))
export const deadAngles = (entry, phase) => {
    const { tilt, tip, pivot } = entry.pose
    return [tip, turnOf({ pivot: pivot * 360 / TAU, knobs: clocksOf(entry) }, phase), -tilt]
}

const writeColors = (colors, hexes) => {
    if (colors.from === hexes) return
    colors.from = hexes
    hexes?.forEach((text, i) => {
        const hex = parseInt(text.slice(1), 16)
        colors[i].value.set((hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255)
    })
}

export const writeDead = (d, entry, diameter, phase) => {
    const { settings, look, corona } = entry
    const { churns, seconds } = deadLoop(entry)
    const [samples, share] = [Math.max(16, diameter), fraction(phase)]
    const { x, y, z } = d.eye.value
    const long = Math.hypot(x, y, z)
    const viewer = [x / long, y / long, z / long]
    const moment = {
        seed: spreadSeed(settings.seed), samples, viewer, churns, seconds, phase: share, time: fraction(share * churns), open: settings.open ?? 0,
        cells: settings.cells / settings.scale, octaves: octavesFor(settings.cells, settings.scale, settings.detail, samples * NOISE_SHARE),
    }
    for (const id of ['seed', 'samples', 'time', 'cells', 'octaves', 'open']) d[id].value = moment[id]
    for (const id of ['contrast', 'warmth', 'limb', 'bend', 'ripples', 'twoFaced', 'scars', 'grown', 'hot']) d[id].value = settings[id] ?? 0
    d.viewer.value.set(...viewer)
    if (d.looks.crust) d.eventCount.value = writeQuakes(d, seededQuakes(settings.seed, settings.quakes, seconds, share))
    for (const [part, rows] of Object.entries(d.rows)) if (rows) d.looks[part].fill(rows.array, moment)
    writeColors(d.colors, entry.colors)
    writeColors(d.second, entry.secondColors)

    const [turn, tip] = [Math.atan2(-viewer[0], viewer[2]), Math.asin(Math.min(1, Math.max(-1, -viewer[1])))]
    d.across.value.set(Math.cos(turn), 0, Math.sin(turn))
    d.down.value.set(-Math.sin(tip) * Math.sin(turn), Math.cos(tip), Math.sin(tip) * Math.cos(turn))
    d.far.value = Math.max(long, CLOSEST)
    d.strength.value = corona?.strength ?? 0
    d.gain.value = (look.kind === 'whiteDwarf' ? DWARF_GLOW : 1) * Math.min(1, d.strength.value * 5)
    d.reach.value = Math.max(corona?.reach ?? 0, 0.001)
}

/* `at` counts whole steps from the middle of the first color, and both ends hold */
const rampAt = (colors, at) => colors.slice(1).reduce((color, next, i) => mix(color, next, clamp(at.sub(i), 0.0, 1.0)), vec3(colors[0]))

export const deadSurface = (direction, d) => {
    const { looks: { ripples, crystal, neutron, crust }, rows } = d
    const hot = neutron ?? crust
    const seen = hot ? seenOnBall(direction, d.eye, d.bend) : { at: direction, facing: dot(direction, normalize(d.eye.sub(direction))) }
    const facing = max(seen.facing, 0.0).toVar()
    const read = (look, ...more) => (at) => look(at, d.seed, d, d.samples, d.time, ...more, true)
    const star = { direction: seen.at.toVar(), facing, samples: d.samples, knobs: d, soft: true }
    const reading = hot
        ? neutronHeat({ ...star, look: neutron ? read(neutron, rows.neutron) : read(crust, d, rows.crust) })
        : dwarfHeat({ ...star, seed: d.seed, ripples: ripples && read(ripples, rows.ripples), crystal: crystal && read(crystal, d.viewer, rows.crystal) })
    const { heat, dark, line, soot, face } = reading

    const slant = facing.oneMinus().toVar()
    const step = heat.oneMinus().mul(RAMP).add(dark.mul(2.0)).sub(0.5).add(slant.mul(slant).mul(slant).mul(COOLER)).toVar()
    if (soot) step.assign(mix(step, max(step, RAMP - 2), smoothstep(0.2, 0.8, soot)))
    const screen = rampAt(d.colors.slice(0, RAMP), step).toVar()
    if (soot) {
        If(face.greaterThan(0.0), () => { screen.assign(mix(screen, rampAt(d.second, step), face)) })
        screen.assign(mix(screen, d.colors[SCAR], smoothstep(0.8, 1.4, soot)))
    }
    const glow = (soot ? line.mul(smoothstep(0.2, 0.8, soot).oneMinus()) : line).toVar()
    screen.assign(mix(screen, d.colors[CRACK], smoothstep(0.08, 0.42, glow)))
    screen.assign(mix(screen, d.colors[0], smoothstep(0.5, 0.95, glow)))
    return { heat, facing, screen, color: hostColor(screen) }
}
