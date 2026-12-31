import { Break, If, Loop, array, dFdx, dFdy, dot, float, length, max, min, normalize, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl'
import { hostColor } from '../light.js'
import { spreadSeed } from '../rng.js'
import { cloudDeck } from './cloudDeck.js'
import { MAP_SAMPLES } from './far.js'
import { starHeat } from './heat.js'
import { fraction, loopOf, movingNumbers, stillNumbers } from './numbers.js'
import { starRamp } from './ramp.js'
import { starFacing, starGain } from './shape.js'
import { SPOT_GROUPS, SPOT_MARKS, placeSpots, readSpots } from './spots.js'

const COLORS = 7
// No pixel grid hides a smooth star's finest noise, so that noise is this much coarser
const NOISE_SHARE = 0.5

// Sample places in a pixel, from its middle: a turned square, then more spread evenly over 1.2 pixels
const FEW = 4
const PLACES = [
    [-0.125, -0.375], [0.375, -0.125], [-0.375, 0.125], [0.125, 0.375],
    ...Array.from({ length: 6 }, (_, i) => [((i * 0.7548777 + 0.5) % 1 - 0.5) * 1.2, ((i * 0.5698403 + 0.5) % 1 - 0.5) * 1.2]),
]
// Two samples from opposite corners, then the rest of the square
const OPPOSITE = [0, 3, 1, 2]
// Brightness between the first samples, 0–1, that calls for the rest
const UNSETTLED = 0.05
// Widths of a sample at mid-disc that a pixel at the edge may cover
const MOST_STRETCH = 8

// uniform() makes a Vector4 from a type's name, which spares the import from three/webgpu
const vectors = (count) => uniformArray(Array.from({ length: count }, () => uniform('vec4').value), 'vec4')

export const createStarUniforms = () => {
    const cover = uniform(0)
    return {
        seed: uniform(1, 'uint'), samples: uniform(256), time: uniform(0), blend: uniform(0), eye: uniform('vec3'),
        outline: uniform(0), squash: uniform(1), swell: uniform(1),
        cells: uniform(4), octaves: uniform(4, 'int'), threads: uniform(0), patches: uniform(0), cover,
        contrast: uniform(1), warmth: uniform(0), poles: uniform(0), limb: uniform(0), limbFloor: uniform(0),
        colors: Array.from({ length: COLORS }, () => uniform('vec3')),
        spots: { cover, places: vectors(SPOT_GROUPS), sizes: vectors(SPOT_GROUPS), marks: vectors(SPOT_GROUPS * SPOT_MARKS) },
        worn: null, first: null,
    }
}

const TAU = 2 * Math.PI
// The entry counts in cycles a second, and numbers.js counts in cycles a minute
const knobsOf = ({ settings }) => ({ ...settings, rotation: settings.spin * 60, churn: settings.churn * 60 })
const loops = new WeakMap()
export const starLoop = (entry) => {
    let loop = loops.get(entry)
    if (!loop) loops.set(entry, loop = loopOf(knobsOf(entry)))
    return loop
}

const wear = (s, entry) => {
    const { settings, look, colors } = entry
    const { seed, marks, floor } = settings
    if (!s.worn || s.worn.seed !== seed || s.worn.marks !== marks) placeSpots(s.spots, seed, marks)
    s.worn = { entry, seed, marks, still: stillNumbers({ cells: settings.cells, knobs: knobsOf(entry) }, look) }
    s.seed.value = spreadSeed(seed)
    // A pair of looks shares one shader, whichever of them comes first
    s.blend.value = !look.second ? 0 : s.first && s.first !== look.first ? 1 - look.mix : look.mix
    s.limbFloor.value = floor
    for (const id of ['outline', 'squash', 'threads', 'patches', 'cover', 'contrast', 'poles', 'limb']) s[id].value = settings[id]
    s.colors.forEach((color, i) => {
        const hex = parseInt(colors[i].slice(1), 16)
        color.value.set((hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255)
    })
}

export const writeStar = (s, entry, samples, phase) => {
    if (s.worn?.entry !== entry) wear(s, entry)
    // A smaller star keeps the far map's detail, so that the two can trade places
    const across = Math.max(MAP_SAMPLES, samples)
    const { swell, cells, octaves, warmth } = movingNumbers(s.worn.still, across * NOISE_SHARE, phase)
    s.samples.value = across * swell
    s.time.value = fraction(fraction(phase) * s.worn.still.loop.churns)
    s.swell.value = swell
    s.cells.value = cells
    s.octaves.value = octaves
    s.warmth.value = warmth
}

export const meshAngles = (entry, phase) => {
    const { tilt, tip, pivot } = entry.pose
    return [tip, fraction(pivot / TAU + starLoop(entry).turns * phase) * TAU, -tilt]
}

/* The average of `shade` over a pixel. Both are vec4s, a screen color first. */
const sampled = (direction, s, most, shade) => {
    // A node can switch between one sample and the first few without another shader
    const live = most.isNode ? most : null
    const count = live ? FEW : most < FEW ? 1 : Math.min(PLACES.length, Math.floor(most))
    if (count === 1) return shade(direction)
    // Outside the loop, because a derivative needs all four pixels of its block
    const [across, down] = [dFdx(direction), dFdy(direction)].map((step) => {
        // Along the ground and short, because at the edge a triangle's far side can sit under a pixel
        const along = step.sub(direction.mul(dot(step, direction))).toVar()
        return along.mul(min(float(2 * MOST_STRETCH).div(s.samples.mul(max(length(along), 0.000001))), 1.0)).toVar()
    })
    const places = array((live ? OPPOSITE.map((i) => PLACES[i]) : PLACES.slice(0, count)).map(([x, y]) => vec2(x, y))).toVar()
    const [sum, taken] = [vec4(0.0).toVar(), float(0.0).toVar()]
    const [least, brightest] = [float(9.0).toVar(), float(-9.0).toVar()]
    // Named, because the looks' loops count with `i`
    Loop({ start: 0, end: live ?? count, type: 'int', condition: '<', name: 'corner' }, ({ corner }) => {
        if (live || count > FEW) If(corner.equal(live ? 2 : FEW).and(brightest.sub(least).lessThan(UNSETTLED)), () => { Break() })
        const place = (live ? places.element(corner).mul(live.greaterThan(1).select(1.0, 0.0)) : places.element(corner)).toVar()
        const seen = shade(normalize(direction.add(across.mul(place.x)).add(down.mul(place.y))).toVar()).toVar()
        if (live || count > FEW) {
            const light = dot(seen.xyz, vec3(0.3, 0.4, 0.3)).toVar()
            least.assign(min(least, light))
            brightest.assign(max(brightest, light))
        }
        sum.addAssign(seen)
        taken.addAssign(1.0)
    })
    return sum.div(taken)
}

const shadeFor = (s, first, second, facingAt) => {
    const read = (look) => look && ((at) => look(at, s.seed, s, s.samples, s.time, true))
    return (at) => {
        const facing = facingAt(at)
        const heat = starHeat({
            direction: at, facing, knobs: s, first: read(first), second: read(second), blend: s.blend,
            // On the Cloud Deck, Cover is cloud, so it wears no spots
            spot: first === cloudDeck ? null : readSpots(at, s.seed, s.spots, s.samples, s.time, true),
        })
        return vec4(starRamp(heat, facing, s.colors), heat)
    }
}

export const starSurface = (direction, s, first, second = null, most = 1) => {
    const eye = s.eye.div(s.swell).toVar()
    const gain = starGain(direction, eye, s)
    const facingAt = (at) => starFacing(at, eye, s.squash, gain).toVar()
    const seen = sampled(direction, s, most, shadeFor(s, first, second, facingAt)).toVar()
    return { heat: seen.w, facing: facingAt(direction), screen: seen.xyz, color: hostColor(seen.xyz) }
}

export const starMap = (direction, s, first, second = null, most = 4) => sampled(direction, s, most, shadeFor(s, first, second, () => float(1.0)))
