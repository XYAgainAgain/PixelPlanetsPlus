import { GreaterDepth, Group, LessEqualDepth, Vector4, type Mesh } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { STEPS } from '../../shared/star/roche.js'
import type { UV4 } from '../common'
import { DEGREE } from '../star/pose'
import { SLOTS } from '../star/spec'
import type { StreamLook, StreamUniforms } from './contract'
import { SWEEP } from './landing'
import { ROOT, atDepth, materialOf } from './marks'
import type { MeasuredStar } from './measure'
import { ease, planeToView, type Layout, type Spill, type Tide, type Vector } from './orbits'
import { PIECES, createRibbon, type Knot, type Piece, type Ribbon, type StreamStand } from './ribbon'
import { layer, type Ready } from './star'
import type { Pose } from './system'

/* Colors that follow another star's, slot by slot */
export const createPalette = (): readonly UV4[] => SLOTS.map(() => uniform(new Vector4(1, 1, 1, 1)))
export const copyPalette = (to: readonly UV4[], from: readonly UV4[]): void => { to.forEach(({ value }, i) => { value.copy(from[i]!.value) }) }

const HOT_SPOT = 52 * DEGREE
/* How the gas lands: along the disk's turn, then inward */
const LANDING = [0.95, 0.31] as const
// The ribbon's first pieces run inside the donor
const SUNK = 6
// Over 1 puts more of the pieces near the donor, where the flare bends
const CLUSTER = 1.6
const alongAt = (i: number): number => Math.max(0, (i - SUNK) / (PIECES - SUNK)) ** CLUSTER
/* From inside the donor, out through its point, across the receiver's disk; places in widths from the receiver. `root` is the depth of the first place. */
const streamPath = (from: Vector, toward: Vector, ahead: readonly [Vector, Vector], root: number, landing: number): readonly Vector[] => {
    const [out, lead] = ahead
    const flat = (at: Vector): readonly [number, number] => [at[0] * out[0] + at[1] * out[1] + at[2] * out[2], at[0] * lead[0] + at[1] * lead[1] + at[2] * lead[2]]
    const inPlane = (a: number, b: number): Vector => [out[0] * a + lead[0] * b, out[1] * a + lead[1] * b, out[2] * a + lead[2] * b]
    const [c, s] = [Math.cos(HOT_SPOT), Math.sin(HOT_SPOT)]
    const [start, way] = [flat(from), flat(toward)]
    const end = [landing * c, landing * s] as const
    const span = Math.hypot(start[0] - end[0], start[1] - end[1])
    const inward = [-s * LANDING[0] - c * LANDING[1], c * LANDING[0] - s * LANDING[1]] as const
    const points = [start, [start[0] + way[0] * span * 0.5, start[1] + way[1] * span * 0.5], [end[0] - inward[0] * span * 0.4, end[1] - inward[1] * span * 0.4], end] as const
    return Array.from({ length: PIECES + 1 }, (_, i) => {
        if (i < SUNK) return inPlane(start[0] - way[0] * root * (1 - i / SUNK), start[1] - way[1] * root * (1 - i / SUNK))
        const t = alongAt(i)
        const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3]
        return inPlane(points.reduce((sum, [a], n) => sum + a * w[n]!, 0), points.reduce((sum, [, b], n) => sum + b * w[n]!, 0))
    })
}
// Receiver radii: across the disk to the star's edge, because the disk is too thin to hide the ribbon's end
const LANDS_AT = 0.95
// Least cosine between the view and the disk's axis, so an edge-on disk keeps some thickness
const THIN = 0.1
/* `rows`, dotted with a place on screen, give the place on the disk, and `slope` its depth. `out` and `rim` are unit vectors along the disk. */
const ontoDisk = (out: Vector, rim: Vector, radius: number): { readonly rows: readonly [number, number, number, number], readonly slope: readonly [number, number] } => {
    const axis = [out[1] * rim[2] - out[2] * rim[1], out[2] * rim[0] - out[0] * rim[2], out[0] * rim[1] - out[1] * rim[0]] as const
    const leans = Math.hypot(axis[0], axis[1])
    const flat = Math.abs(axis[2])
    // The disk's long direction on screen
    const [x, y] = leans > 1e-6 ? [-axis[1] / leans, axis[0] / leans] : [1, 0]
    // Its short one, along the disk: exactly edge-on, the screen has no trace of it
    const short = [-axis[2] * y, axis[2] * x, axis[0] * y - axis[1] * x] as const
    const facing = axis[2] < 0 ? -1 : 1
    const row = (way: Vector): readonly [number, number] => {
        const [along, across] = [way[0] * x + way[1] * y, (way[0] * short[0] + way[1] * short[1] + way[2] * short[2]) * facing / Math.max(THIN, flat)]
        return [(along * x - across * y) / radius, (along * y + across * x) / radius]
    }
    return { rows: [...row(out), ...row(rim)], slope: [out[2], rim[2]] }
}
// Donor radii: where the spout leaves the star's outline, behind the point, and how far past it the flare runs
const DEPTH = 0.5
const FILLET = 0.6
/* Half the star's width DEPTH behind its point, and how fast that shrinks toward it, all in mean radii */
const shoulder = ({ shape, length }: Tide): readonly [number, number] => {
    const at = (i: number): readonly [number, number] => {
        const c = 1 - 2 * (i / STEPS) ** 2
        const r = shape ? (shape.plane[i]! + shape.pole[i]!) / 2 : 1
        return [length - r * c, r * Math.sqrt(1 - c * c)]
    }
    let i = 1
    while (i < STEPS - 1 && at(i)[0] < DEPTH) i += 1
    const [[x0, y0], [x1, y1]] = [at(i - 1), at(i)]
    const slope = (y1 - y0) / Math.max(1e-6, x1 - x0)
    return [y0 + (DEPTH - x0) * slope, slope]
}
// Receiver radii: the most of it the stream may span as it lands
const MOUTH = 0.4
// Donor radii that count as root; past them no corona reaches the ribbon
const ROOT_LENGTH = 0.6
// Donor radii a second
const PACE = 0.9
// Donor radii per noise repeat, at 4 flowNoise cells a radius
const LAP_LENGTH = 4

const unit = (path: readonly Vector[], from: number, to: number): Vector => {
    const [a, b] = [path[from]!, path[to]!]
    const long = Math.max(1e-9, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
    return [(b[0] - a[0]) / long, (b[1] - a[1]) / long, (b[2] - a[2]) / long]
}

export interface Flow {
    readonly spill: Spill
    readonly stars: readonly MeasuredStar[]
    readonly layout: Layout
    readonly orbit: Pose
    // A stretched orbit's gas comes only near the closest pass, unless a hand set the Stream
    readonly steady: boolean
    readonly seconds: number
    // Art pixels across the widest star, and across the picture
    readonly across: number
    readonly cells: number
    readonly phase: number
    readonly salt: number
    readonly dither: number
    // Art pixels across the donor as drawn, because its point rides the pulse
    readonly drawn: number
    readonly donor: readonly UV4[]
    readonly receiver: readonly UV4[]
    // Art pixels from the receiver: a nova's shell, or 0, and how far it has swept the gas out
    readonly shell: number
    readonly swept: number
    // Draw orders
    readonly fallAt: number
    readonly beyondAt: number
    readonly rootAt: number
}

/* The gas that one star spills onto another, centered on the receiver */
export const createStream = (look: StreamLook) => {
    const u: StreamUniforms = { flow: uniform(0), phase: uniform(0), laps: uniform(1), long: uniform(1), mouth: uniform(0.1), salt: uniform(1), donor: createPalette(), receiver: createPalette() }
    // The part outside a nova's shell sorts apart from the part inside
    const [fall, beyond] = [createRibbon(look, u), createRibbon(look, u)]
    // The root over a donor behind: whole around its pixels, faded in on top of them
    const free = createRibbon(look, u, { depthTest: true, depthFunc: LessEqualDepth })
    const covering = createRibbon(look, u, { depthTest: true, depthFunc: GreaterDepth }, true)
    for (const { mesh } of [free, covering]) atDepth(materialOf(mesh), ROOT)
    const all = [fall, beyond, free, covering]
    let twin: Ribbon | null = null
    const [falls, roots, beyonds] = [layer(0).add(fall.mesh), layer(0).add(free.mesh, covering.mesh), layer(0).add(beyond.mesh)]
    return {
        root: new Group().add(falls, roots, beyonds),
        meshes: all.map(({ mesh }): Mesh => mesh),
        /* The whole ribbon's depth, for rings. Its parent has to move as `root` does. */
        stand: (stand: StreamStand): Mesh => (twin ??= createRibbon(look, u, { depthTest: true, depthFunc: LessEqualDepth }, false, stand)).mesh,
        dress: ({ spill, stars, layout, orbit, steady, seconds, across, cells, phase, salt, dither, drawn, donor, receiver, shell, swept, fallAt, beyondAt, rootAt }: Flow, ready: Ready): void => {
            const tide = layout.tides[spill.donor]!
            const flow = spill.flow * (steady ? 1 : ease(0.2, 0.8, (tide.length - 1) / (stars[spill.donor]!.length - 1)))
            const [d, r] = [layout.places[spill.donor]!, layout.places[spill.receiver]!]
            const [radius, landing] = [stars[spill.donor]!.width / 2, stars[spill.receiver]!.width / 2]
            const apart = Math.hypot(d.x - r.x, d.y - r.y, d.z - r.z)
            const bearing = layout.bearings[spill.donor]! + Math.PI
            const ahead = [[(d.x - r.x) / apart, (d.y - r.y) / apart, (d.z - r.z) / apart], planeToView(orbit, [Math.cos(bearing), -Math.sin(bearing)])] as const
            const root = radius * tide.length * drawn / stars[spill.donor]!.ball
            const from: Vector = [d.x - r.x + tide.toward[0] * root, d.y - r.y + tide.toward[1] * root, d.z - r.z + tide.toward[2] * root]
            const [hip, slope] = shoulder(tide)
            const narrow = Math.min(1, MOUTH * landing / radius / look.half(1, flow))
            // End-on, the star's face takes over from the flare
            const wrap = ease(0.35, 0.85, Math.hypot(tide.toward[0], tide.toward[1]))
            const widthAt = (along: number): number => look.half(along, flow) * (1 + (narrow - 1) * ease(0, 1, along))
            const path = streamPath(from, tide.toward, ahead, DEPTH * radius, LANDS_AT * landing)
            let far = -DEPTH
            const leanAt = (i: number): number => {
                const [a, b] = [path[Math.max(0, i - 1)]!, path[Math.min(PIECES, i + 1)]!]
                return Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1e-9, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
            }
            const joinAt = (i: number): Vector => {
                const [before, after] = [Math.max(0, i - 1), Math.min(PIECES - 1, i)]
                const [a, b] = [unit(path, before, before + 1), unit(path, after, after + 1)]
                const long = Math.max(1e-9, Math.hypot(a[0] + b[0], a[1] + b[1], a[2] + b[2]))
                return [(a[0] + b[0]) / long, (a[1] + b[1]) / long, (a[2] + b[2]) / long]
            }
            const knots = path.map(([x, y, z], i): Knot => {
                if (i) far += Math.hypot(x - path[i - 1]![0], y - path[i - 1]![1], z - path[i - 1]![2]) / radius
                const along = alongAt(i)
                // A cubic from the star's outline to the stream, so neither end shows a corner
                const t = Math.min(1, (far + DEPTH) / (DEPTH + FILLET))
                const flare = wrap * ((2 * t ** 3 - 3 * t ** 2 + 1) * (hip * 0.96 - widthAt(along)) - (t ** 3 - 2 * t ** 2 + t) * (DEPTH + FILLET) * slope)
                return { x: x * across, y: y * across, z: z * across, lean: leanAt(i), join: joinAt(i), along, far, half: (widthAt(along) + Math.max(0, flare)) * radius * across }
            })
            const rooted = ease(-0.8, -0.35, (r.z - d.z) / apart)
            const isRoot = ([a]: Piece): boolean => rooted > 0 && a.far < ROOT_LENGTH && a.along < 0.45
            const pieces = knots.slice(1).map((knot, i): Piece => [knots[i]!, knot, i + 1 === PIECES]).sort(([a, b], [c, e]) => a.z + b.z - c.z - e.z)
            // The disk turns from `ahead[0]` toward `ahead[1]`
            const onDisk = (turn: number): Vector => {
                const [c, s] = [Math.cos(turn), Math.sin(turn)]
                return [ahead[0][0] * c + ahead[1][0] * s, ahead[0][1] * c + ahead[1][1] * s, ahead[0][2] * c + ahead[1][2] * s]
            }
            const ball = stars[spill.receiver]!.ball / 2
            const halfway = onDisk(HOT_SPOT + SWEEP / 2)
            const [[ox, oy, oz], [lx, ly, lz]] = ahead
            const disk = ontoDisk(onDisk(HOT_SPOT), onDisk(HOT_SPOT + Math.PI / 2), ball)
            const [rest, near] = [pieces.filter((piece) => !isRoot(piece)), pieces.filter(isRoot)]
            // On a stretched orbit the gas fades in whole
            const shown = ease(0, 0.12, flow / spill.flow)
            fall.mesh.visible = shown > 0 && ready(fall.mesh)
            beyond.mesh.visible = shown > 0 && shell > 0 && ready(beyond.mesh)
            for (const { mesh } of [free, covering]) mesh.visible = shown > 0 && near.length > 0 && ready(mesh)
            // A hidden mesh uploads nothing
            if (fall.mesh.visible) fall.write(rest, { x: halfway[0] * ball, y: halfway[1] * ball, half: ball })
            if (beyond.mesh.visible) beyond.write(rest, null)
            for (const half of [free, covering]) if (half.mesh.visible) half.write(near, null)
            if (twin) {
                twin.mesh.visible = shown > 0
                twin.write(pieces, { x: halfway[0] * ball, y: halfway[1] * ball, half: ball })
                twin.amount.value = shown
                twin.span.value.set(swept, 1e6)
            }
            for (const half of [fall, beyond, free]) half.amount.value = shown
            covering.amount.value = shown * rooted
            fall.span.value.set(swept, shell || 1e6)
            beyond.span.value.set(shell || 1e6, 1e6)
            for (const half of [free, covering]) half.span.value.set(swept, 1e6)
            u.flow.value = flow
            u.phase.value = phase
            u.laps.value = Math.max(1, Math.round(seconds * PACE / LAP_LENGTH))
            u.long.value = far
            u.mouth.value = widthAt(1) * radius / landing
            u.salt.value = salt
            copyPalette(u.donor, donor)
            copyPalette(u.receiver, receiver)
            for (const half of twin ? [...all, twin] : all) {
                half.frame.value = cells
                half.ditherMode.value = dither
                half.plane.value.set(...disk.rows)
                half.slope.value.set(...disk.slope)
                half.axis.value.set(oy * lz - oz * ly, oz * lx - ox * lz, ox * ly - oy * lx)
                half.ball.value = ball
            }
            falls.renderOrder = fallAt
            beyonds.renderOrder = beyondAt
            roots.renderOrder = rootAt
        },
    }
}
export type Stream = ReturnType<typeof createStream>
