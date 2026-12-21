import { createRng, deriveSeed, type Rng } from '../../rng'
import { FULL_SPEED, innerEdge, largestRock, matchesPlanet, type Host, type RingSpec } from './spec'

/* Only integer math, the four basic operations, and Math.sqrt, which browsers round alike, so a seed keeps its rocks. */

type Vec3 = [number, number, number]
type Quat = [number, number, number, number]

export interface Rock {
    // Orbit radius, height, angle in turns, then size: at the loop's start and at its end
    from: Quat
    to: Quat
    // Which way it faces at the start, then the axis and the half turns that bring it round to the next rock's facing
    facing: Quat
    spin: Quat
    // Offset into the shape noise at both ends
    shape: Vec3
    nextShape: Vec3
    // Two side lengths against the longest, then a tone from -1 to 1, at both ends
    form: Vec3
    nextForm: Vec3
    // The largest in its lane. A lane shares one level of detail, or a rock would change shape as the loop closes.
    laneSize: number
}

const MOST_ROCKS = 24_000
// Rocks that share one path and hand their places on
const LANE = 36
// How far a lane's rocks spread across the belt, as a share of its width
const LANE_SPREAD = 0.36
// How much slower the outer edge turns: half the inner edge's rate
const OUTER_LAG = 1

const turnBetween = ([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat => [
    bx * aw - bw * ax - by * az + bz * ay,
    by * aw - bw * ay - bz * ax + bx * az,
    bz * aw - bw * az - bx * ay + by * ax,
    bw * aw + bx * ax + by * ay + bz * az,
]

// Three halvings bring the angle under 12 degrees, where five terms reach 1e-8.
const arc = (y: number, x: number): number => {
    let t = y / (Math.sqrt(x * x + y * y) + x)
    for (let i = 0; i < 3; i += 1) t /= 1 + Math.sqrt(1 + t * t)
    const s = t * t
    return 16 * t * (1 - s * (1 / 3 - s * (1 / 5 - s * (1 / 7 - s / 9))))
}

const inDisc = (rng: Rng): [number, number, number] => {
    for (;;) {
        const [x, y] = [rng.next() * 2 - 1, rng.next() * 2 - 1]
        const square = x * x + y * y
        if (square < 1 && square > 1e-6) return [x, y, square]
    }
}
/* Marsaglia's pick of an even random facing. */
const anyFacing = (rng: Rng): Quat => {
    const [x, y, s] = inDisc(rng)
    const [z, w, t] = inDisc(rng)
    const root = Math.sqrt((1 - s) / t)
    return [x, y, z * root, w * root]
}

interface Member {
    // 0–1 across the belt
    across: number
    // -1 to 1 through its height
    up: number
    turn: number
    // 0 for the smallest rock to 1 for the largest
    rank: number
    facing: Quat
    shape: Vec3
    form: Vec3
    laps: number
}

export const wrapRockPhase = (phase: number): number => phase - Math.floor(phase)

const within = (value: number): number => Math.min(1, Math.max(0, value))

/* A lane depends on its seed and number so density can add lanes without reseeding any. */
const createLane = (seed: number, lane: number): Member[] => {
    const rng = createRng(deriveSeed(seed, 1000 + lane))
    const { next } = rng
    // Even steps spread the lanes over the belt and over the sizes, however many are shown.
    const middle = wrapRockPhase(0.37 + lane * 0.6180339887) * 0.64 + (next() + next()) * 0.18
    const rank = wrapRockPhase(0.83 + lane * 0.7548776662)
    const start = next()
    const base: Vec3 = [next(), next(), next()]
    return Array.from({ length: LANE }, (_, i) => {
        const up = next() * 2 - 1
        return {
            across: within(middle + (next() - 0.5) * LANE_SPREAD),
            up: up * Math.abs(up),
            // Under half a place either way, so a rock handing over one place ahead never runs backward
            turn: start + (i + (next() - 0.5) * 0.9) / LANE,
            rank: within(rank + (next() - 0.5) * 0.16),
            facing: anyFacing(rng),
            // Near each other in the noise, so a rock's shape shifts only a little over the loop
            shape: base.map((v) => v + (next() - 0.5) * 0.3) as Vec3,
            form: [0.6 + next() * 0.4, 0.55 + next() * 0.4, next() * 2 - 1],
            laps: (next() < 0.5 ? -1 : 1) * (1 + Math.floor(next() * 2)),
        }
    })
}

/* Places to move ahead in a loop. A moving ring moves at least one, so a slow one creeps instead of standing still. */
const movingAhead = (places: number, speed: number): number => {
    const ahead = Math.round(places)
    return ahead === 0 && speed !== 0 ? Math.sign(speed) : ahead
}

/* Lanes hold similarly sized rocks so a handoff does not visibly resize them.
   `stretch` counts export loops in one run of the live clock. */
const layOutBelt = (ring: RingSpec, host: Host, stretch: number): Rock[] => {
    const inner = innerEdge(ring, host)
    const outer = inner + ring.width
    const largest = largestRock(ring)
    const smallest = largest * (0.5 * (1 - ring.detail) + 0.09 * ring.detail)
    const gap = 1 - (smallest / largest) * (smallest / largest)
    const sizeOf = (rank: number): number => smallest / Math.sqrt(1 - rank * gap)
    const half = ring.thickness * ring.width / 2
    const turns = (matchesPlanet(ring.speed) ? -1 : ring.speed * FULL_SPEED) * stretch
    const tumbles = 2 * Math.round(stretch)
    // Square planet widths of rock still to place
    let wanted = Math.PI * (outer * outer - inner * inner) * ring.density * ring.density * (0.75 + 0.25 * ring.density) * 1.9

    const rocks: Rock[] = []
    for (let lane = 0; wanted > 0 && rocks.length + LANE <= MOST_ROCKS; lane += 1) {
        const members = createLane(ring.seed, lane)
        const area = members.reduce((sum, { rank }) => sum + sizeOf(rank) * sizeOf(rank), 0) * Math.PI
        // The last lane grows in as the density rises, so nothing pops.
        const grown = Math.sqrt(Math.min(1, wanted / area))
        wanted -= area
        if (grown < 0.2) break
        const places = members.map((member) => {
            const { across, up, turn, rank } = member
            const brim = across * 2 - 1
            const place: Quat = [inner + across * ring.width, up * half * Math.sqrt(Math.max(0, 1 - brim * brim)), turn, sizeOf(rank) * grown]
            return { ...member, place }
        })
        const laneSize = Math.max(...places.map(({ place }) => place[3]))
        const middle = members.reduce((sum, { across }) => sum + across, 0) / LANE
        const ahead = movingAhead(turns / (1 + OUTER_LAG * middle) * LANE, ring.speed)
        places.forEach(({ place, facing, shape, form, laps }, i) => {
            const target = places[((i + ahead) % LANE + LANE) % LANE]!
            const [x, y, z, w] = turnBetween(facing, target.facing)
            const size = Math.sqrt(x * x + y * y + z * z)
            const axis: Vec3 = size > 1e-6 ? [x / size, y / size, z / size] : [0, 1, 0]
            rocks.push({
                from: place,
                to: [target.place[0], target.place[1], target.place[2] + Math.floor((i + ahead) / LANE), target.place[3]],
                facing,
                // One half turn is 1, so whole turns are even.
                spin: [...axis, ring.speed === 0 ? 0 : (size > 1e-6 ? arc(size, w) / Math.PI * 2 : 0) + laps * tumbles],
                shape, nextShape: target.shape, form, nextForm: target.form, laneSize,
            })
        })
    }
    return rocks
}

// Large chunks at the head of each clump, then the most bits trailing them
const PARENTS = 3
const MOST_BITS = 72
// A tail's length, against the average room between clumps
const TAIL_LENGTH = 1.4

/* Turns around the ring, in order. One gap is tiny and one huge against the rest, so the clumps bunch and spread. */
const clumpCenters = (seed: number, clumps: number): number[] => {
    const { next } = createRng(deriveSeed(seed, 2998))
    const gaps = Array.from({ length: clumps }, () => 0.4 + next() * 1.2)
    const tiny = Math.floor(next() * clumps)
    gaps[tiny] = 0.15
    gaps[(tiny + 1 + Math.floor(next() * (clumps - 1))) % clumps] = 4
    const total = gaps.reduce((sum, gap) => sum + gap, 0)
    let at = next()
    return gaps.map((gap) => (at += gap / total) - gap / total)
}
// Radial drift along a tail, against its length: the outer end trails, the inner end runs ahead.
const SHEAR = 0.22

/* What every clump shares for one member, so a member keeps its part as it turns into the next clump's. */
interface Part {
    // Along the tail: 0 at the head, 1 at the end, and negative ahead of the head
    along: number
    // Out from the tail's line, in largest chunks
    aside: number
    up: number
    // Against the largest chunk
    size: number
    shape: Vec3
    form: Vec3
}

/* Bits come biggest first, so a higher density adds smaller ones. */
const createParts = (seed: number, detail: number): Part[] => {
    const { next } = createRng(deriveSeed(seed, 3000))
    const spread = (): number => next() + next() + next() - 1.5
    const biggest = 0.42
    const smallest = biggest * (0.7 * (1 - detail) + 0.08 * detail)
    const gap = 1 - (smallest / biggest) * (smallest / biggest)
    const ranks = Array.from({ length: MOST_BITS }, () => next()).sort((a, b) => b - a)
    return Array.from({ length: PARENTS + MOST_BITS }, (_, i) => {
        const v = next()
        const lead = next() < 0.22
        const [aside, up] = [spread(), next() * 2 - 1]
        const shape: Vec3 = [next(), next(), next()]
        const [a, b, tone] = [next(), next(), next() * 2 - 1]
        if (i < PARENTS) return { along: [0, 0.04 + v * 0.3, -0.12 + v * 0.6][i]!, aside: aside * 0.3, up: up * 0.3, size: [1, 0.66, 0.48][i]!, shape, form: [0.65 + a * 0.35, 0.6 + b * 0.35, tone] }
        const size = smallest / Math.sqrt(1 - ranks[i - PARENTS]! * gap)
        // Smaller bits wander farther from the head.
        const reach = 1.15 - size / biggest * 0.5
        return { along: (lead ? -0.35 : 1) * v * Math.sqrt(v) * reach, aside: aside * (1 + 2 * v * v), up, size, shape, form: [0.45 + a * 0.5, 0.4 + b * 0.5, tone] }
    })
}

/* A shattered moon: a few clumps around the ring, each a head of large chunks with a tail of bits.
   Over a loop each clump moves ahead by whole clumps and every member turns into the same member of the clump it reaches. */
const layOutDebris = (ring: RingSpec, host: Host, stretch: number): Rock[] => {
    const inner = innerEdge(ring, host)
    const largest = largestRock(ring)
    const half = ring.thickness * ring.width / 2
    const turns = (matchesPlanet(ring.speed) ? -1 : ring.speed * FULL_SPEED) * stretch
    const tumbles = 2 * Math.round(stretch)
    const way = ring.speed < 0 ? -1 : 1
    const parts = createParts(ring.seed, ring.detail)
    const shown = PARENTS + ring.density * MOST_BITS
    const clumps = 4 + Math.floor(createRng(deriveSeed(ring.seed, 2999)).next() * 4)
    const centers = clumpCenters(ring.seed, clumps)
    // Every clump shares one tail, so a member moves exactly as far as its clump, and clumps keep their order: none runs backward.
    const tail = TAIL_LENGTH / clumps

    const layouts = Array.from({ length: clumps }, (_, clump) => {
        const rng = createRng(deriveSeed(ring.seed, 3100 + clump))
        const { next } = rng
        const center = centers[clump]!
        const across = 0.15 + next() * 0.7
        const middle = inner + across * ring.width
        const drift = tail * 2 * Math.PI * middle * SHEAR * (0.5 + next())
        const [mass, rise] = [0.85 + next() * 0.15, next() * 2 - 1]
        return parts.map((part, i) => {
            const { along } = part
            const radius = Math.min(inner + ring.width, Math.max(inner, middle + along * drift + (part.aside + (next() - 0.5) * 1.2) * largest))
            const brim = (radius - inner) / ring.width * 2 - 1
            const grown = Math.min(1, Math.max(0, shown - i))
            // Within ±1, the height that framing allows for
            const up = rise * 0.5 + part.up * 0.35 + (next() - 0.5) * 0.3
            return {
                place: [radius, up * half * Math.sqrt(Math.max(0, 1 - brim * brim)), center - way * along * tail, part.size * largest * mass * (1 - next() * 0.2) * grown] as Quat,
                facing: anyFacing(rng),
                shape: part.shape.map((v) => v + (next() - 0.5) * 0.3) as Vec3,
                form: part.form.map((v, k) => v + (next() - 0.5) * (k === 2 ? 0.3 : 0.08)) as Vec3,
                laps: (next() < 0.5 ? -1 : 1) * (i < PARENTS ? 1 : 1 + Math.floor(next() * 2)),
            }
        })
    })

    // Clumps sit near the middle of the belt on average, which sets their pace.
    const ahead = movingAhead(turns / (1 + OUTER_LAG * 0.5) * clumps, ring.speed)
    const rocks: Rock[] = []
    parts.forEach((_, i) => {
        if (shown - i <= 0) return
        const laneSize = Math.max(...layouts.map((members) => members[i]!.place[3]))
        layouts.forEach((members, clump) => {
            const { place, facing, shape, form, laps } = members[i]!
            const reached = clump + ahead
            const target = layouts[(reached % clumps + clumps) % clumps]![i]!
            const [x, y, z, w] = turnBetween(facing, target.facing)
            const size = Math.sqrt(x * x + y * y + z * z)
            const axis: Vec3 = size > 1e-6 ? [x / size, y / size, z / size] : [0, 1, 0]
            rocks.push({
                from: place,
                to: [target.place[0], target.place[1], target.place[2] + Math.floor(reached / clumps), target.place[3]],
                facing,
                spin: [...axis, ring.speed === 0 ? 0 : (size > 1e-6 ? arc(size, w) / Math.PI * 2 : 0) + laps * tumbles],
                shape, nextShape: target.shape, form, nextForm: target.form, laneSize,
            })
        })
    })
    return rocks
}

export const layOutRocks = (ring: RingSpec, host: Host, stretch: number): Rock[] =>
    (ring.style === 'broken' ? layOutDebris : layOutBelt)(ring, host, stretch)
