import type { AnyStar } from '../star/choice'
import { ballOf, cellsFor, starReach } from '../star/frame'
import { modelOf } from '../star/family'
import type { DeadStar } from '../deadStar/spec'
import { launchReach } from '../star/prominences/growth'
import type { Star } from '../star/spec'
import { remember, starFor } from './cast'
import { distanceOf, ease, farthestOf, fillOf, isEight, isLocked, layoutAt, longestOf, nearestOf, phasesOf, secondsOf, spillOf, swellOf, widthsOf, type Spill } from './orbits'
import type { System } from './system'

export interface MeasuredStar {
    readonly star: AnyStar
    readonly width: number
    // Center to point at the closest pass, in its radii
    readonly length: number
    // Art pixels across the round part
    readonly ball: number
    // Art pixels that a star of Size 100% spans; more than `ball` only for a small dead star
    readonly pixels: number
    // Art pixels across the star's picture, a multiple of 16 so the dither keeps its place on the star
    readonly cells: number
    readonly locked: boolean
    // 0–1: how far its pose has given way to the orbit's
    readonly yields: number
}
export interface Measured {
    readonly stars: readonly MeasuredStar[]
    // Art pixels across the picture, at any pose
    readonly cells: number
    // Widths across it
    readonly span: number
    readonly seconds: number
    readonly spill: Spill | null
    // The rim of the disk that the gas feeds, in radii of the star that takes it
    readonly rim: number
    // The white dwarf that takes gas and can go nova
    readonly burster: number | null
    // Widths from each star's center to a partner's surface when that is nearest, and from the middle to the star at its farthest
    readonly clear: readonly number[]
    readonly far: readonly number[]
    // Widths from the middle that hold every star
    readonly orbit: number
}
const steps16 = (cells: number): number => 16 * Math.ceil(cells / 16)

// Receiver radii
const WIDEST_RIM = 2.3
// Widths around a white dwarf that a nova's shell may fill
export const NOVA_ROOM = 1

const SAMPLES = 90
const FLAT = { tilt: 0, tip: 0, pivot: 0 }
/* What no Pixels change */
const orbitOf = (system: System) => {
    const layouts = phasesOf(system, SAMPLES).map((phase) => layoutAt(system, FLAT, phase))
    // The samples add a third star's pull, and can miss the closest pass
    const lengths = system.bodies.map((_, i) => Math.max(longestOf(system, i), 1 + (Math.max(...layouts.map(({ tides }) => tides[i]!.length)) - 1) * 1.03))
    return { lengths, nearest: nearestOf(system), far: farthestOf(system), spill: spillOf(system), eight: isEight(system) }
}
const orbits = new WeakMap<System, ReturnType<typeof orbitOf>>()
const measureNow = (system: System, pixels: number, live: boolean): Measured => {
    const widths = widthsOf(system)
    const orbit = orbits.get(system) ?? orbitOf(system)
    orbits.set(system, orbit)
    const reaches: number[] = []
    const stars = system.bodies.map((body, i): MeasuredStar => {
        const star = starFor(body)
        const [width, length] = [widths[i]!, orbit.lengths[i]!]
        const ball = ballOf(width, pixels)
        const dead = body.type === 'deadStar'
        const full = dead ? ball / (star as DeadStar).knobs.size : ball
        const reach = (dead ? modelOf('deadStar').reach(star, full) * full / ball : starReach(star as Star, undefined, live ? launchReach((star as Star).knobs.flares) : 0)) * length
        reaches.push(reach)
        return { star, width, length, ball, pixels: full, cells: steps16(cellsFor(reach, ball)), locked: isLocked(system, i), yields: ease(0.35, 0.6, fillOf(system, i)) }
    })
    const { spill } = orbit
    let rim = 1
    if (spill) {
        const center = system.centers.find(({ id }) => id === system.bodies[spill.donor]!.circles)!
        const gap = distanceOf(system, center) * (1 - center.eccentricity) - widths[spill.donor]! / 2 * orbit.lengths[spill.donor]!
        const widest = Math.min(WIDEST_RIM, Math.max(1.15, gap * 0.66 / (widths[spill.receiver]! / 2)))
        rim = 1 + (widest - 1) * (0.45 + 0.55 * ease(0, 0.35, spill.flow))
        reaches[spill.receiver] = Math.max(reaches[spill.receiver]!, rim * 1.05)
    }
    const burster = spill && (stars[spill.receiver]!.star as DeadStar).kind === 'whiteDwarf' ? spill.receiver : null
    const rooms = reaches.map((reach, i) => {
        const { ball, width } = stars[i]!
        // A tiny star is drawn wider than it asks
        return Math.max(reach * (ball > width * pixels + 1 ? ball / pixels : width) / 2, burster === i ? NOVA_ROOM : 0)
    })
    const edges = stars.map(({ ball, width, length }, i) => Math.max(ball / pixels, width) / 2 * length * swellOf(system.bodies[i]!))
    const clear = orbit.nearest.map((gaps) => Math.min(...gaps.map((gap, j) => gap - edges[j]!)))
    const span = 2 * Math.max(...orbit.far.map((far, i) => far + rooms[i]!)) * (orbit.eight ? 1 : 1.004)
    return { stars, cells: steps16(span * pixels + 4), span, seconds: secondsOf(system), spill, rim, burster, clear, far: orbit.far, orbit: Math.max(...orbit.far.map((far, i) => far + edges[i]!)) }
}

// The screen's Pixels and the asked ones, on the stage and in an export
const MOST = 6
const known = new WeakMap<System, Map<number, Measured>>()
/* A `live` picture has room for clicked eruptions */
export const measure = (system: System, pixels: number, live = false): Measured => {
    const sizes = known.get(system) ?? new Map<number, Measured>()
    known.set(system, sizes)
    return remember(sizes, MOST, live ? -pixels : pixels, () => measureNow(system, pixels, live))
}
