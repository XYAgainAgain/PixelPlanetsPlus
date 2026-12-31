/* Free of three.js. Rings on the stars of a group: who wears each one, and how wide it can be. */
import { dustRim } from '../disk/spec'
import { EVERYONE, FRAME_MARGIN, HOST_RADIUS, farthest, isDisk, matchesPlanet, outerEdge, sameRing, type DiskRing, type HostBody, type RingSpec } from '../ring/spec'
import { DEFAULT_KNOBS, MAX_RINGS, type PlanetKnobs } from '../settings'
import { modelOf } from '../star/family'
import { cellsFor } from '../star/frame'
import { loopOf } from '../star/spec'
import { remember, starFor } from './cast'
import { measure, type Measured } from './measure'
import { isLocked } from './orbits'
import { isReal, type System } from './system'

export interface RingHost extends HostBody {
    // A star's ID, or EVERYONE
    readonly id: string
    // Art pixels in one host width
    readonly pixels: number
    // Host widths from its center that a ring can fill
    readonly room: number
    readonly pace: number
    // Widths of the widest star from the group's middle, at the farthest
    readonly far: number
}
export interface Worn {
    readonly ring: RingSpec
    readonly host: RingHost
    // As drawn, or null where the star has no room for it
    readonly fitted: RingSpec | null
}

/* A ring whose star has left goes to the first star */
export const hostIdOf = ({ circles }: RingSpec, { bodies }: Pick<System, 'bodies'>): string =>
    circles === EVERYONE || bodies.some(({ id }) => id === circles) ? circles! : bodies[0]!.id

// Fiftieths, so the live clock's wrap at 1,000 loops falls on a whole run of the rings
const PACES = 50
const paceOf = (seconds: number, alone: number): number => Math.max(1, Math.round(seconds / alone * PACES)) / PACES

/* Art pixels from the group's middle to a ring's far rim */
const reachOf = ({ host, fitted }: Worn, pixels: number): number => fitted ? host.far * pixels + farthest(fitted, host) * host.pixels : 0
/* `inside` are the rings that one around everyone has to hold too */
const hostOf = (system: System, id: string, measured: Measured, pixels: number, inside: readonly Worn[] = []): RingHost => {
    const { seconds, stars, clear, far, orbit } = measured
    const i = system.bodies.findIndex((body) => body.id === id)
    const { type, circles } = system.bodies[Math.max(0, i)]!
    const { star, pixels: across, length } = stars[Math.max(0, i)]!
    const pace = paceOf(seconds, loopOf(star.knobs).seconds)
    // The circle around every star stands in for a planet
    if (i < 0) return { id, radius: HOST_RADIUS, turns: 1, pixels: 2 * Math.ceil(Math.max(orbit * pixels, ...inside.map((worn) => reachOf(worn, pixels)))), room: Infinity, pace, far: 0 }
    const turns = isLocked(system, i) ? system.centers.find((center) => center.id === circles)!.laps : loopOf({ ...star.knobs, loop: seconds }).turns
    const { rims, ...body } = modelOf(type).body(star, across)
    // Past the point of a star that its partner stretches. Gas starts inside of its star, and `outer` counts from the surface.
    const dust = rims && length > 1 ? Math.max(rims.dust, dustRim(body.radius / HOST_RADIUS / (body.size ?? 1) * length)) : rims?.dust
    return { ...body, radius: body.radius * length, ...(rims && { rims: { ...rims, dust: dust! } }), id, turns, pixels: across, room: clear[i]! * pixels / across, pace, far: far[i]! }
}

// Under this share of its size, or this many art pixels, a ring is left out
const LEAST_SHARE = 0.15
const LEAST_PIXELS = 2
const scaled = (ring: RingSpec, share: number): RingSpec =>
    share === 1 ? ring : { ...ring, distance: ring.distance * share, width: ring.width * share, scale: ring.scale * share }
/* The share of its size at which a ring clears the nearest partner, 0–1; 0 where it can't */
const shareOf = (ring: RingSpec, host: RingHost): number => {
    let share = 1
    for (let i = 0; i < 6; i += 1) {
        const far = farthest(scaled(ring, share), host)
        if (far <= host.room) return share
        share *= Math.max(0, (host.room - host.radius) / (far - host.radius)) * 0.995
        if (share < LEAST_SHARE || share * ring.width * host.pixels < LEAST_PIXELS) return 0
    }
    return 0
}
/* The star sets where a Disk starts, so only its rim can come in */
const fitDisk = (disk: DiskRing, host: RingHost): RingSpec | null => {
    const over = farthest(disk, host) - host.room
    const width = disk.width - over / (host.size ?? 1)
    return over <= 0 ? disk : width < disk.width * LEAST_SHARE || width * host.pixels < LEAST_PIXELS ? null : { ...disk, width }
}
/* Rings on one star shrink together, so they never slide over each other */
const fitAll = (rings: readonly { readonly ring: RingSpec, readonly host: RingHost }[]): readonly Worn[] => {
    const shares = rings.map(({ ring, host }) => isDisk(ring) ? 1 : shareOf(ring, host))
    return rings.map(({ ring, host }, i): Worn => {
        if (isDisk(ring)) return { ring, host, fitted: fitDisk(ring, host) }
        const together = shares.filter((share, j) => share > 0 && rings[j]!.host === host)
        return { ring, host, fitted: shares[i] ? scaled(ring, Math.min(...together)) : null }
    })
}

// The screen's Pixels and the asked ones, on the stage and in an export
const MOST = 6
const known = new WeakMap<System, { readonly rings: readonly RingSpec[], readonly byPixels: Map<number, readonly Worn[]> }>()
/* The same list while nothing changes */
export const ringsOn = (system: System, rings: readonly RingSpec[], pixels: number): readonly Worn[] => {
    const last = known.get(system)
    const { byPixels } = last?.rings === rings ? last : { byPixels: new Map<number, readonly Worn[]>() }
    if (last?.rings !== rings) known.set(system, { rings, byPixels })
    return remember(byPixels, MOST, pixels, () => {
        const measured = measure(system, pixels)
        const hosts = new Map(system.bodies.map(({ id }) => [id, hostOf(system, id, measured, pixels)]))
        const inner = fitAll(rings.flatMap((ring) => {
            const host = hosts.get(hostIdOf(ring, system))
            return host ? [{ ring, host }] : []
        }))
        const around = inner.length < rings.length ? hostOf(system, EVERYONE, measured, pixels, inner) : null
        return rings.map((ring) => inner.find((each) => each.ring === ring) ?? { ring, host: around!, fitted: ring })
    })
}
/* Art pixels across the picture. Hidden rings count, so showing one never cuts it off. */
export const ringedCells = (system: System, rings: readonly RingSpec[], pixels: number, live = false): number => {
    const reach = Math.max(0, ...ringsOn(system, rings, pixels).map(({ host, fitted }) => fitted ? host.far * pixels + FRAME_MARGIN * farthest(fitted, host) * host.pixels : 0))
    return Math.max(measure(system, pixels, live).cells, 16 * Math.ceil(2 * reach / 16))
}

/* Three at most, one Disk on each star and one around everyone, and one shift for the rings that share a clock */
export const settleRings = (system: System, rings: readonly RingSpec[]): readonly RingSpec[] => {
    const shifts = new Map<string, number>()
    return rings.map((ring): RingSpec => {
        const { shift = 0, ...rest } = ring
        const circles = hostIdOf(ring, system)
        const key = clockKey(circles, isMatched(ring))
        if (!shifts.has(key)) shifts.set(key, shift)
        const now = shifts.get(key)!
        return { ...rest, circles, ...(now && { shift: now }) }
    }).filter((ring, i, all) => !isDisk(ring) || all.findIndex((other) => isDisk(other) && other.circles === ring.circles) === i).slice(0, MAX_RINGS)
}
export const isMatched = (ring: RingSpec): boolean => !isDisk(ring) && matchesPlanet(ring.speed)
/* Rings that match a star's turning keep another clock than the rest */
export const clockKey = (host: string, matched: boolean): string => `${host} ${matched}`
/* Art pixels across the picture of a star with its Disk */
export const diskCells = (worn: readonly Worn[], id: string): number => Math.max(0, ...worn.map(({ host, fitted }) =>
    fitted && host.id === id && isDisk(fitted) ? 16 * Math.ceil(cellsFor(outerEdge(fitted, host) / HOST_RADIUS, host.pixels) / 16) : 0))

// Room that a seed's ring needs, as a share of its size
const SEEDED_SHARE = 0.5
/* What each star of a story would wear alone. Real systems open bare. */
export const seedsRings = ({ from, bodies }: Pick<System, 'from' | 'bodies'>): readonly RingSpec[] => isReal(from) ? []
    : bodies.flatMap((body) => modelOf(body.type).rings(body.seed, starFor(body).colors, body.choice).map((ring) => ({ ...ring, circles: body.id })))
/* Those that have room, which a story opens with */
export const standingRings = (system: System): readonly RingSpec[] => {
    const measured = measure(system, 512)
    return seedsRings(system).filter((ring) => {
        // A stream already gives this star a disk
        if (measured.spill && system.bodies[measured.spill.receiver]!.id === ring.circles) return false
        const [{ fitted }] = fitAll([{ ring, host: hostOf(system, ring.circles!, measured, 512) }]) as [Worn]
        return fitted !== null && fitted.width >= ring.width * SEEDED_SHARE
    }).slice(0, MAX_RINGS)
}
/* A moved orbit can take a seed's ring its room, and it still counts */
export const wearsSeeds = (system: System, worn: readonly RingSpec[]): boolean => {
    const all = seedsRings(system)
    return worn.every((ring) => all.some((each) => sameRing(ring, each))) && standingRings(system).every((each) => worn.some((ring) => sameRing(ring, each)))
}
/* A group's knobs hold nothing else */
export const groupKnobs = (group: System, rings: readonly RingSpec[], { tip, pivot }: Pick<PlanetKnobs, 'tip' | 'pivot'>): PlanetKnobs => {
    const worn = settleRings(group, rings)
    return { ...DEFAULT_KNOBS, tip, pivot, group, ...(worn.length && { rings: worn }) }
}
