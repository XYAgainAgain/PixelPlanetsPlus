import { atan, floor, fract, int, uniform, uniformArray } from 'three/tsl'
import { fraction } from '../numbers.js'

const TURN = 2 * Math.PI
const ROOTS = 28
export const SECTORS = 32
export const SWAY = 0.7
const MOST_FILED = 256

// uniform() makes a vector from a type's name, which spares the import from three/webgpu
const vector = (type) => uniform(type).value
const vectors = (count) => Array.from({ length: count }, () => vector('vec4'))

export const createCoronaKnobs = () => ({
    reach: uniform(0.4),
    strength: uniform(0.6),
    pulse: uniform(0),
    sway: uniform('vec2'),
})

const scramble = (value) => {
    let h = Math.imul(value ^ (value >>> 15), 0x2C1B3C6D)
    h = Math.imul(h ^ (h >>> 12), 0x297A2D39)
    return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32
}

/* In the star's frame */
const seedRoots = (salt) => Array.from({ length: ROOTS }, (_, i) => {
    const any = (n) => scramble((salt + (i * 4 + n) * 0x9E3779B1) >>> 0)
    // Steps of 11 visit every row, so any first few roots still cover the star
    const y = 1 - (2 * ((i * 11 + Math.floor(scramble(salt ^ 0x5bd1) * ROOTS)) % ROOTS) + 0.4 + any(0) * 1.2) / ROOTS
    const turn = i * 2.39996 + any(1) * 1.1 + scramble(salt) * TURN
    const flat = Math.sqrt(Math.max(0, 1 - y * y))
    return { x: Math.cos(turn) * flat, y, z: Math.sin(turn) * flat, any: any(2) }
})

export const tallOf = ({ tip, squash }) => Math.hypot(Math.cos(tip.value) * squash.value, Math.sin(tip.value))

export const underEdge = ({ outline, samples }) => 0.002 + 2 * (1 + 4 * outline.value) / samples.value

export const createSource = (star, knobs) => {
    const steps = []
    let roots = []
    let rootSalt = -1

    const live = (get) => {
        const node = uniform(0)
        steps.push(() => { node.value = get() })
        return node
    }
    const liveVector = (type, set) => {
        const node = uniform(type)
        steps.push(() => { set(node.value) })
        return node
    }
    const livePair = (set) => liveVector('vec2', set)
    const liveTriple = (set) => liveVector('vec3', set)
    const clock = (laps, start = 0) => fraction(fraction(star.time.value * laps) + start)
    const rooted = () => {
        if (rootSalt !== star.seed.value) {
            rootSalt = star.seed.value
            roots = seedRoots(rootSalt)
        }
        return roots
    }
    // Seen from close by, the edge is where a direction leans this far toward the eye
    const near = () => star.near?.value ?? 0
    const swellOf = (toward) => Math.sqrt(1 - near() ** 2) / (1 - near() * toward)
    const eachSector = (from, to, visit) => {
        const first = Math.floor(from / TURN * SECTORS - 0.01)
        const last = Math.min(first + SECTORS - 1, Math.floor(to / TURN * SECTORS + 0.01))
        for (let i = first; i <= last; i += 1) visit(((i % SECTORS) + SECTORS) % SECTORS)
    }
    /* Per sector: x and y are the lowest and highest height in use, and z is 0 when empty */
    const createRooms = (fill) => {
        const rooms = vectors(SECTORS)
        const node = uniformArray(rooms, 'vec4')
        const clear = () => { for (const room of rooms) room.set(9, -1, 0, 0) }
        const add = ({ angle, span, low, high }) => {
            const tall = tallOf(star)
            const top = Math.max(high - 1, 0)
            const wide = span + knobs.sway.value.length() * SWAY * top * top / (top + 0.25)
            // The mesh's angles are on the round star, before the squash
            const unsquash = (at) => at + Math.atan2(Math.sin(at) * Math.cos(at) * (1 - tall), Math.cos(at) ** 2 * tall + Math.sin(at) ** 2)
            const whole = wide >= Math.PI
            eachSector(whole ? 0 : unsquash(angle - wide), whole ? TURN : unsquash(angle + wide), (sector) => {
                const room = rooms[sector]
                room.set(Math.min(room.x, low - 1), Math.max(room.y, high - 1), 1, 0)
            })
        }
        if (fill) steps.push(() => { clear(); fill(add) })
        return { node, clear, add }
    }
    return {
        star,
        knobs,
        live,
        livePair,
        liveTriple,
        spin: (angle) => livePair((value) => { value.set(Math.cos(angle.value), Math.sin(angle.value)) }),
        clock,
        wave: (laps, start = 0) => live(() => Math.sin(clock(laps, start) * TURN)),
        /* Mirrors drift() in ../parts.js */
        orbit: (laps, reach, start = 0) => liveTriple((value) => {
            const angle = clock(laps) * TURN + start
            value.set(Math.sin(angle), Math.cos(angle), Math.sin(angle + 2.1)).multiplyScalar(reach)
        }),
        quads: (count, set) => Array.from({ length: count }, (_, i) => liveVector('vec4', (value) => { set(value, i, rooted()) })),
        rooms: (fill) => createRooms(fill).node,
        list: (width, fill) => {
            const slots = vectors(MOST_FILED * width)
            const data = uniformArray(slots, 'vec4')
            const starts = vectors(SECTORS)
            const index = uniformArray(starts, 'vec4')
            const sectors = Array.from({ length: SECTORS }, () => [])
            const rooms = createRooms()
            steps.push(() => {
                for (const sector of sectors) sector.length = 0
                rooms.clear()
                fill((room, ...values) => {
                    const span = Math.min(room.span, Math.PI)
                    eachSector(room.angle - span, room.angle + span, (sector) => { sectors[sector].push(values) })
                    rooms.add(room)
                }, rooted())
                let used = 0
                sectors.forEach((sector, i) => {
                    const first = used
                    for (const values of sector) {
                        if (used === MOST_FILED) throw new Error(`A corona's shapes take more than ${MOST_FILED} places in its sectors.`)
                        for (let n = 0; n < width; n += 1) slots[used * width + n].set(values[n * 4] ?? 0, values[n * 4 + 1] ?? 0, values[n * 4 + 2] ?? 0, values[n * 4 + 3] ?? 0)
                        used += 1
                    }
                    starts[i].set(first, used - first, 0, 0)
                })
            })
            return {
                rooms: rooms.node,
                near: (at) => {
                    const sector = int(floor(fract(atan(at.y, at.x).div(TURN).add(1.0)).mul(SECTORS)).min(SECTORS - 1))
                    const found = index.element(sector).toVar()
                    return { first: int(found.x).toVar(), count: int(found.y).toVar() }
                },
                read: (item, part = 0) => data.element(item.mul(width).add(part)),
            }
        },
        pole: (side = 1) => Math.cos(star.tip.value) * star.squash.value / tallOf(star) * swellOf(side * Math.abs(Math.sin(star.tip.value))),
        gaze: ({ x, y, z }) => {
            const { turn, tip } = star
            const back = z * Math.cos(turn.value) - x * Math.sin(turn.value)
            // A squashed disc made round looks like a ball tipped a little further
            const tall = tallOf(star)
            const [c, s] = [Math.cos(tip.value) * star.squash.value / tall, Math.sin(tip.value) / tall]
            const across = x * Math.cos(turn.value) + z * Math.sin(turn.value)
            const down = y * c + back * s
            const toward = back * c - y * s
            const swell = swellOf(toward)
            const short = Math.max(Math.hypot(across, down) * swell, 0.001)
            // Place.at keeps the screen's directions, so only the distance is the round star's
            const share = short / Math.max(Math.hypot(across, down * tall), 0.001)
            return { x: across * share, y: down * tall * share, z: toward - near(), short }
        },
        refresh: () => { for (const step of steps) step() },
    }
}
