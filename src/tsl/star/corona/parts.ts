import { BufferAttribute, BufferGeometry, Mesh, MeshBasicNodeMaterial, Vector2, Vector3, Vector4, type Node } from 'three/webgpu'
import { Fn, If, atan, attribute, cos, dot, float, floor, fract, int, length, log, max, min, mix, normalize, positionGeometry, sin, uniform, uniformArray, varying, vec2, vec3, vec4 } from 'three/tsl'
import type { NF, NV2, NV3, NV4 } from '../../common'
import { paletteAt } from '../../ring/common'
import { askew, salted, swing } from '../noise'
import { artRank } from '../shape'
import { SLOTS } from '../spec'
import type { StarShared } from '../uniforms'
import { fraction as wrap } from '../motion'

export { fraction as wrap } from '../motion'
export { ease, mix as blend } from '../prominences/growth'

export type NI = Node<'int'>

const TURN = 2 * Math.PI

export const createCoronaKnobs = () => ({
    // Star radii above the edge
    reach: uniform(0.4),
    strength: uniform(0.6),
    pulse: uniform(0),
    // Screen axes, y down
    sway: uniform(new Vector2()),
})
export type CoronaKnobs = ReturnType<typeof createCoronaKnobs>

const scramble = (value: number): number => {
    let h = Math.imul(value ^ (value >>> 15), 0x2C1B3C6D)
    h = Math.imul(h ^ (h >>> 12), 0x297A2D39)
    return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32
}

export interface Root { readonly x: number, readonly y: number, readonly z: number, readonly any: number }
const ROOTS = 28
const SECTORS = 32
// Radians a full sway bends a far streamer
const SWAY = 0.7
const MOST_FILED = 256

/* What a shape can touch, level with the pole: angle and half-angle in radians, radii in star radii */
export interface Room { readonly angle: number, readonly span: number, readonly low: number, readonly high: number }

/* In the star's frame */
const seedRoots = (salt: number): Root[] => Array.from({ length: ROOTS }, (_, i) => {
    const any = (n: number): number => scramble((salt + (i * 4 + n) * 0x9E3779B1) >>> 0)
    // Steps of 11 visit every row, so any first few roots still cover the star
    const y = 1 - (2 * ((i * 11 + Math.floor(scramble(salt ^ 0x5bd1) * ROOTS)) % ROOTS) + 0.4 + any(0) * 1.2) / ROOTS
    const turn = i * 2.39996 + any(1) * 1.1 + scramble(salt) * TURN
    const flat = Math.sqrt(Math.max(0, 1 - y * y))
    return { x: Math.cos(turn) * flat, y, z: Math.sin(turn) * flat, any: any(2) }
})

/* Mirrors discTall() in ../prominences/parts.ts */
const tallOf = ({ tip, squash }: StarShared): number => Math.hypot(Math.cos(tip.value) * squash.value, Math.sin(tip.value))

/* Star radii under the edge where the back band starts, because the disc rounds art pixels differently */
export const underEdge = ({ outline, pixels }: StarShared): number => 0.002 + 2 * (1 + 4 * outline.value) / pixels.value

const createSource = (u: StarShared, c: CoronaKnobs) => {
    const steps: (() => void)[] = []
    let roots: Root[] = []
    let rootSalt = -1

    const live = (get: () => number) => {
        const node = uniform(0)
        steps.push(() => { node.value = get() })
        return node
    }
    const livePair = (set: (value: Vector2) => void) => {
        const node = uniform(new Vector2())
        steps.push(() => { set(node.value) })
        return node
    }
    const liveTriple = (set: (value: Vector3) => void) => {
        const node = uniform(new Vector3())
        steps.push(() => { set(node.value) })
        return node
    }
    /* x is the cosine, y the sine */
    const spin = (angle: { value: number }) => livePair((value) => { value.set(Math.cos(angle.value), Math.sin(angle.value)) })
    /* 0–1, `laps` rounds per churn */
    const clock = (laps: number, start = 0): number => wrap(wrap(u.phase.value * u.churns.value * laps) + start)
    const rooted = (): readonly Root[] => {
        if (rootSalt !== u.salt.value) {
            rootSalt = u.salt.value
            roots = seedRoots(rootSalt)
        }
        return roots
    }
    const eachSector = (from: number, to: number, visit: (sector: number) => void): void => {
        const first = Math.floor(from / TURN * SECTORS - 0.01)
        const last = Math.min(first + SECTORS - 1, Math.floor(to / TURN * SECTORS + 0.01))
        for (let i = first; i <= last; i += 1) visit(((i % SECTORS) + SECTORS) % SECTORS)
    }
    /* Per sector: x and y are the lowest and highest height in use, and z is 0 when empty */
    const createRooms = (fill?: (add: (room: Room) => void) => void) => {
        const rooms = Array.from({ length: SECTORS }, () => new Vector4())
        const node = uniformArray<'vec4'>(rooms, 'vec4')
        const clear = (): void => { for (const room of rooms) room.set(9, -1, 0, 0) }
        const add = ({ angle, span, low, high }: Room): void => {
            const tall = tallOf(u)
            const top = Math.max(high - 1, 0)
            const wide = span + c.sway.value.length() * SWAY * top * top / (top + 0.25)
            // The mesh's angles are on the round star, before the squash
            const unsquash = (at: number): number => at + Math.atan2(Math.sin(at) * Math.cos(at) * (1 - tall), Math.cos(at) ** 2 * tall + Math.sin(at) ** 2)
            const whole = wide >= Math.PI
            eachSector(whole ? 0 : unsquash(angle - wide), whole ? TURN : unsquash(angle + wide), (sector) => {
                const room = rooms[sector]!
                room.set(Math.min(room.x, low - 1), Math.max(room.y, high - 1), 1, 0)
            })
        }
        if (fill) steps.push(() => { clear(); fill(add) })
        return { node, clear, add }
    }
    return {
        u,
        c,
        live,
        livePair,
        liveTriple,
        spin,
        clock,
        wave: (laps: number, start = 0) => live(() => Math.sin(clock(laps, start) * TURN)),
        /* Mirrors drift() in ../noise.ts */
        orbit: (laps: number, reach: number, start = 0) => liveTriple((value) => {
            const angle = clock(laps) * TURN + start
            value.set(Math.sin(angle), Math.cos(angle), Math.sin(angle + 2.1)).multiplyScalar(reach)
        }),
        quads: (count: number, set: (value: Vector4, index: number, roots: readonly Root[]) => void) => Array.from({ length: count }, (_, i) => {
            const node = uniform(new Vector4())
            steps.push(() => { set(node.value, i, rooted()) })
            return node
        }),
        rooms: (fill: (add: (room: Room) => void) => void) => createRooms(fill).node,
        /* `width` vec4s per shape, filed by sector so a pixel visits only the few nearby */
        list: (width: number, fill: (add: (room: Room, ...values: number[]) => void, roots: readonly Root[]) => void) => {
            const slots = Array.from({ length: MOST_FILED * width }, () => new Vector4())
            const data = uniformArray<'vec4'>(slots, 'vec4')
            const starts = Array.from({ length: SECTORS }, () => new Vector4())
            const index = uniformArray<'vec4'>(starts, 'vec4')
            const sectors: number[][][] = Array.from({ length: SECTORS }, () => [])
            const rooms = createRooms()
            steps.push(() => {
                for (const sector of sectors) sector.length = 0
                rooms.clear()
                fill((room, ...values) => {
                    const span = Math.min(room.span, Math.PI)
                    eachSector(room.angle - span, room.angle + span, (sector) => { sectors[sector]!.push(values) })
                    rooms.add(room)
                }, rooted())
                let used = 0
                sectors.forEach((sector, i) => {
                    const first = used
                    for (const values of sector) {
                        if (used === MOST_FILED) break
                        for (let n = 0; n < width; n += 1) slots[used * width + n]!.set(values[n * 4] ?? 0, values[n * 4 + 1] ?? 0, values[n * 4 + 2] ?? 0, values[n * 4 + 3] ?? 0)
                        used += 1
                    }
                    starts[i]!.set(first, used - first, 0, 0)
                })
            })
            return {
                rooms: rooms.node,
                near: (at: NV2): { first: NI, count: NI } => {
                    const sector = int(floor(fract(atan(at.y, at.x).div(TURN).add(1.0)).mul(SECTORS)).min(SECTORS - 1))
                    const found = index.element(sector).toVar()
                    return { first: int(found.x).toVar(), count: int(found.y).toVar() }
                },
                read: (item: NI, part = 0): NV4 => data.element(item.mul(width).add(part)) as unknown as NV4,
            }
        },
        /* The visible pole's share of the way from the disc's center to its edge */
        pole: (): number => Math.cos(u.tip.value) * u.squash.value / tallOf(u),
        /* Level with the pole. `short` is 1 at the edge, near 0 in the middle; z is above 0 on the near side. */
        gaze: ({ x, y, z }: Pick<Root, 'x' | 'y' | 'z'>): { x: number, y: number, z: number, short: number } => {
            const { turn, tip } = u
            const back = z * Math.cos(turn.value) - x * Math.sin(turn.value)
            // A squashed disc made round looks like a ball tipped a little further
            const tall = tallOf(u)
            const [c, s] = [Math.cos(tip.value) * u.squash.value / tall, Math.sin(tip.value) / tall]
            const across = x * Math.cos(turn.value) + z * Math.sin(turn.value)
            const down = y * c + back * s
            const short = Math.max(Math.hypot(across, down), 0.001)
            // Place.at keeps the screen's directions, so only the distance is the round star's
            const share = short / Math.max(Math.hypot(across, down * tall), 0.001)
            return { x: across * share, y: down * tall * share, z: back * c - y * s, short }
        },
        refresh: (): void => { for (const step of steps) step() },
    }
}
export type Source = ReturnType<typeof createSource>

/* An art pixel around the star, with the sway and the edge's bulge undone */
export interface Place {
    /* Star radii above the edge */
    readonly h: NF
    /* 0 at the edge, 1 at the full reach */
    readonly t: NF
    /* On a perfectly round star of radius 1, level with the pole */
    readonly at: NV2
    /* The star's edge below this pixel, in the star's frame */
    readonly rim: NV3
    /* `rim` turned only by the hand, because fine noise flickers at a rotating star's edge */
    readonly still: NV3
    /* Level → the frame of `still` */
    readonly steady: (level: NV2) => NV3
    readonly rank: NF
    readonly lap: NF
}
export interface Painter {
    paint: (place: Place) => NV4
    /* Per vertex, so a slow noise of the angle alone is almost free */
    lap?: (rim: NV3) => NF
    /* Cheaply rejects pixels before the rest of the Place */
    only?: (at: NV2) => Node<'bool'>
    rooms?: ReturnType<Source['rooms']>
}
export type Style = (source: Source, front: boolean) => Painter

const SIDES = 512
/* z is 0 on the inner circle, 1 on the star's edge, and 2 on the outer one. Segments share no vertices, so neighbors can cover different heights. */
const createRing = (): BufferGeometry => {
    const spots: number[] = []
    const sectors: number[] = []
    const faces: number[] = []
    for (let i = 0; i < SIDES; i += 1) {
        for (const angle of [i / SIDES * TURN, (i + 1) / SIDES * TURN]) {
            for (const circle of [0, 1, 2]) {
                spots.push(Math.cos(angle), Math.sin(angle), circle)
                sectors.push(Math.floor(i * SECTORS / SIDES))
            }
        }
        const a = i * 6
        faces.push(a, a + 3, a + 1, a + 3, a + 4, a + 1, a + 1, a + 4, a + 2, a + 4, a + 5, a + 2)
    }
    return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(spots), 3))
        .setAttribute('sector', new BufferAttribute(new Float32Array(sectors), 1)).setIndex(faces)
}

/* Star radii above the edge; a null `from` is just under the disc's edge, and a null `to` is the full reach */
export const createBand = (u: StarShared, c: CoronaKnobs, style: Style, front: boolean, from: number | null, to: number | null): Mesh => {
    const source = createSource(u, c)
    const { live, livePair, spin, orbit } = source
    const tilt = spin(u.tilt)
    const tip = spin(u.tip)
    const turn = spin(u.turn)
    const grip = spin(u.grip)
    const tall = live(() => tallOf(u))
    const top = live(() => to ?? c.reach.value)
    const bottom = live(() => from ?? -underEdge(u))
    const margin = live(() => 4 / u.pixels.value / tall.value)
    const lean = livePair((value) => {
        const { x, y } = c.sway.value
        value.set(x * tilt.value.x - y * tilt.value.y, x * tilt.value.y + y * tilt.value.x).multiplyScalar(SWAY)
    })
    const wideAt = orbit(1, 0.35)
    const fineAt = orbit(-2, 0.3, 1.0)
    const { paint, lap, only, rooms } = style(source, front)

    const turnedBy = (turn: typeof grip) => (flat: NV2): NV3 => {
        const back = flat.y.mul(tip.y)
        return vec3(flat.x.mul(turn.x).sub(back.mul(turn.y)), flat.y.mul(tip.x), flat.x.mul(turn.y).add(back.mul(turn.x)))
    }
    const toStar = turnedBy(turn)
    const steady = turnedBy(grip)
    // xy: place on the picture, 0–1. z: the edge's bulge. w: the style's lap.
    const corner = varying(Fn(() => {
        const round = positionGeometry.xy.mul(vec2(1.0, tall)).toVar()
        const under = toStar(normalize(round)).toVar()
        // Mirrors bulge() in shape.ts
        const edge = swing(under.mul(1.7).add(wideAt), salted(u, 90)).mul(0.72)
            .add(swing(under.mul(5.3).add(fineAt), salted(u, 91)).mul(0.28)).mul(u.outline).add(1.0).toVar()
        const room = rooms ? rooms.element(int(attribute<'float'>('sector', 'float'))).toVar() : null
        const inner = max(edge.mul((room ? max(room.x, bottom) : bottom).add(1.0)).sub(margin), 0.0).toVar()
        const outer = edge.mul((room ? min(room.y, top) : top).add(1.0)).add(margin).toVar()
        const middle = edge.clamp(inner, max(inner, outer))
        const far = mix(mix(inner, middle, min(positionGeometry.z, 1.0)), outer, max(positionGeometry.z.sub(1.0), 0.0))
        const ring = round.mul(room ? far.mul(room.z) : far).toVar()
        const spot = vec2(ring.x.mul(tilt.x).add(ring.y.mul(tilt.y)), ring.y.mul(tilt.x).sub(ring.x.mul(tilt.y)))
        return vec4(spot.mul(u.pixels.div(u.frame).mul(0.5)).add(0.5), edge, lap ? lap(under) : 0.0)
    })())
    const raw = corner.xy
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
    material.positionNode = vec3(corner.x.sub(0.5), float(0.5).sub(corner.y), 0.0)
    material.fragmentNode = Fn(() => {
        const out = vec4(0.0).toVar()
        const flat = floor(raw.mul(u.frame)).sub(u.frame.mul(0.5)).mul(2.0).div(u.pixels).toVar()
        const level = vec2(flat.x.mul(tilt.x).sub(flat.y.mul(tilt.y)), flat.x.mul(tilt.y).add(flat.y.mul(tilt.x))).toVar()
        const h = length(vec2(level.x, level.y.div(tall))).div(corner.z).sub(1.0).toVar()
        If(h.greaterThan(bottom).and(h.lessThan(top)), () => {
            const up = normalize(level.add(vec2(0.000001, 0.0))).toVar()
            const side = vec2(up.y.negate(), up.x).toVar()
            const high = max(h, 0.0).toVar()
            const straight = normalize(up.sub(side.mul(dot(lean, side)).mul(high.mul(high).div(high.add(0.25))))).toVar()
            const at = straight.mul(max(h.add(1.0), 0.0001)).toVar()
            const fill = (): void => {
                out.assign(paint({
                    h,
                    t: h.div(c.reach).toVar(),
                    at,
                    rim: toStar(straight).toVar(),
                    still: steady(straight).toVar(),
                    steady,
                    rank: artRank(u, raw).toVar(),
                    lap: corner.w,
                }))
            }
            if (only) If(only(at), fill)
            else fill()
        })
        return out
    })()

    const mesh = new Mesh(createRing(), material)
    mesh.frustumCulled = false
    mesh.onBeforeRender = source.refresh
    return mesh
}

/* Bends the lookup, because value noise shows its straight grid at high Pixels */
export const unbox = (at: NV3): NV3 => {
    const bent = at.add(sin(at.yzx.mul(1.9)).mul(0.5)).toVar()
    return askew(bent.add(sin(bent.zxy.mul(3.7)).mul(0.17)))
}

/* Shapes are round on screen at `stretch` 1 */
export const createStream = (source: Source, freq: number, tube: number, stretch: number, laps: number): ((place: Place) => NV3) => {
    const flow = source.live(() => (laps ? source.clock(laps) * Math.PI : 0))
    const { tip, grip } = source.u
    const toViewer = source.liveTriple((value) => { value.set(-Math.cos(tip.value) * Math.sin(grip.value), -Math.sin(tip.value), Math.cos(tip.value) * Math.cos(grip.value)) })
    return ({ h, still }) => {
        const half = log(max(h.add(1.0), 0.0001)).mul(Math.sqrt(freq * freq - tube * tube) * stretch / tube / 2).sub(flow).toVar()
        const c = cos(half).toVar()
        const s = sin(half).mul(Math.sqrt((freq + tube) / (freq - tube))).toVar()
        const whole = c.mul(c).add(s.mul(s)).toVar()
        return still.mul(c.mul(c).sub(s.mul(s)).div(whole).mul(tube).add(freq)).add(toViewer.mul(c.mul(s).mul(2 * tube).div(whole)))
    }
}

const slot = (name: typeof SLOTS[number]): number => SLOTS.indexOf(name)
export const HOT = [slot('White-hot'), slot('Bright'), slot('Corona inner'), slot('Corona middle'), slot('Corona outer')]
export const DARK = [slot('Corona middle'), slot('Corona outer'), slot('Vein'), slot('Spot core')]
export const DUST = [slot('Corona middle'), slot('Corona outer'), slot('Vein')]

/* Heat 1 is the first of `steps`, and 0 or less is nothing; `hatch` is the share of a step that dithers */
export const flatten = (u: StarShared, heat: NF, rank: NF, steps: number[], hatch = 0.5): NV4 => {
    const step = floor(float(1.0).sub(heat).mul(steps.length).add(rank.mul(hatch))).toVar()
    const out = paletteAt(steps.map((i) => u.colors[i]!), step)
    If(step.greaterThanEqual(steps.length), () => { out.assign(vec4(0.0)) })
    return out
}

/* A tone the surface has: a darker one outlines the disc, a hotter one outshines it */
export const spill = (u: StarShared, heat: NF, rank: NF): NV4 => flatten(u, heat.sub(0.6).mul(2.5), rank, HOT.slice(1, 2), 0.45)
