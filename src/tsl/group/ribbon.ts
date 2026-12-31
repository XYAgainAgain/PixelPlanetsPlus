import { BufferAttribute, BufferGeometry, Mesh, MeshBasicNodeMaterial, Vector2, Vector3, Vector4, type MeshBasicNodeMaterialParameters } from 'three/webgpu'
import { Discard, Fn, If, abs, clamp, cross, depth as fragDepth, dot, float, floor, int, length, max, min, mix, normalize, positionGeometry, select, sqrt, uniform, uniformArray, varying, vec2, vec3, vec4 } from 'three/tsl'
import type { NF, NV2, NV3, NV4, UF } from '../common'
import { ditherRank } from '../lighting'
import { createDitherMode } from '../lightRig'
import { flat } from '../star/prominences/parts'
import type { StreamLook, StreamUniforms } from './contract'
import { paintLanding } from './landing'
import { standAt, type Stand } from './marks'
import type { Vector } from './orbits'
import { fallen, streaks } from './paint'

export const PIECES = 34
// Art pixels
const SEAM = 0.3
const THINNEST = 0.75
// Donor radii behind the point
const RISE = 0.34
/* Art px from the picture's middle, y down, z to the viewer. `join`: normal of the cut shared with the next piece. */
export interface Knot { readonly x: number, readonly y: number, readonly z: number, readonly along: number, readonly far: number, readonly half: number, readonly lean: number, readonly join: Vector }
/* The last piece of a ribbon ends round */
export type Piece = readonly [Knot, Knot, boolean]

/* A square per piece, xy: the corner, z: the piece. The last one is the landing. */
const createSquares = (): BufferGeometry => {
    const spots: number[] = []
    const faces: number[] = []
    for (let i = 0; i <= PIECES; i += 1) {
        spots.push(0, 0, i, 1, 0, i, 0, 1, i, 1, 1, i)
        faces.push(...[0, 2, 1, 1, 2, 3].map((corner) => i * 4 + corner))
    }
    return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(spots), 3)).setIndex(faces)
}
const vectors = (count: number) => uniformArray<'vec4'>(Array.from({ length: count }, () => new Vector4()), 'vec4')

/* `bend`: art pixels that the donor's end stands past the receiver's */
export interface StreamStand extends Stand { readonly bend: UF }

/* `frame` is in art pixels across the square picture that the mesh spans, from −0.5 to 0.5 */
/* `rises`: dithers in along its root, for a stream that climbs out of the donor's face. `stand`: it leaves its depth and no color. */
export const createRibbon = (look: StreamLook, u: StreamUniforms, depth: Pick<MeshBasicNodeMaterialParameters, 'depthTest' | 'depthFunc'> = { depthTest: false }, rises = false, stand: StreamStand | null = null) => {
    const frame = uniform(256)
    const ditherMode = createDitherMode()
    // 0–1: how much of it shows
    const amount = uniform(1)
    // Per piece. x, y: its first end, z, w: its last.
    const ends = vectors(PIECES + 1)
    // Half-width at each end, then `along` at each end
    const sizes = vectors(PIECES + 1)
    // x, y: `far` at each end, z: 1 for a piece, 2 for the landing, 0 for neither, w: 1 for the last piece
    const more = vectors(PIECES + 1)
    // x, y: `lean` at each end, z: length in space, art pixels, w: the share of it that comes toward the viewer
    const slants = vectors(PIECES + 1)
    // Each end's cut, and w: its depth
    const joins = [vectors(PIECES + 1), vectors(PIECES + 1)] as const
    // Dotted with art pixels from the receiver's middle, xy and zw give the place on the disk
    const plane = uniform(new Vector4(1, 0, 0, 1))
    // Dotted with that place, the depth in receiver radii
    const slope = uniform(new Vector2())
    // The receiver's radius, which hides what passes behind it
    const ball = uniform(1)
    // Art pixels from the receiver's middle: the gas shows between these
    const span = uniform(new Vector2(0, 1e6))
    // The orbit's axis, in the view's axes
    const axis = uniform(new Vector3(0, 0, 1))
    const index = int(positionGeometry.z)
    const [end, size, extra, slant, first, last] = [ends, sizes, more, slants, ...joins].map((list) => flat(list.element(index) as unknown as NV4)) as [NV4, NV4, NV4, NV4, NV4, NV4]
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, ...depth, ...(stand && { depthWrite: true, colorWrite: false }) })
    const raw = varying(Fn(() => {
        const [at, wide, on] = [ends.element(index).toVar(), sizes.element(index).toVar(), min(more.element(index).z, 1.0)]
        const margin = max(wide.x, wide.y).add(1.0)
        const low = floor(min(at.xy, at.zw).sub(margin))
        const high = floor(max(at.xy, at.zw).add(margin)).add(1.0)
        return mix(low, high, positionGeometry.xy.mul(on)).div(frame).add(0.5)
    })()) as unknown as NV2
    material.positionNode = vec3(raw.x.sub(0.5), float(0.5).sub(raw.y), 0.0) as NV3
    material.fragmentNode = Fn(() => {
        const cell = floor(raw.mul(frame)).sub(frame.mul(0.5)).toVar()
        const rank = ditherRank(raw, frame, ditherMode).toVar()
        If(rank.greaterThanEqual(amount), () => { Discard() })
        const out = vec4(0.0).toVar()
        const tall = stand && float(0.0).toVar()
        // Its edges reach farthest back, where they hide the star's edge
        const climb = (far: NF, across: NF, lean: NF): void => {
            if (!rises) return
            const line = streaks(fallen(far, u), across.mul(1.6), u)
            If(far.div(lean.mul(RISE).add(0.05)).add(1.0).add(across.mul(across).mul(0.4)).add(line.mul(0.9)).lessThanEqual(rank), () => { out.assign(vec4(0.0)) })
        }
        const hidden = (depth: NF) => {
            const away = length(vec3(cell, depth)).toVar()
            return depth.lessThan(0.0).and(length(cell).lessThan(ball)).or(away.lessThan(span.x.mul(rank.mul(0.35).add(1.0)))).or(away.greaterThanEqual(span.y))
        }
        const slice = (): void => {
            // A slice of a cone: |p|² = l² + r(l)², solved for the depth, with l along the slice and r its radius there
            const run = vec3(end.zw.sub(end.xy), slant.z.mul(slant.w)).toVar()
            const toward = run.div(slant.z).toVar()
            const gap = cell.sub(end.xy).toVar()
            const swell = size.y.sub(size.x).div(slant.z).toVar()
            const start = dot(gap, toward.xy).toVar()
            const girth = size.x.add(swell.mul(start)).toVar()
            const a = float(1.0).sub(toward.z.mul(toward.z).mul(swell.mul(swell).add(1.0))).toVar()
            const b = start.add(girth.mul(swell)).mul(toward.z).mul(-2.0).toVar()
            const c = dot(gap, gap).sub(start.mul(start)).sub(girth.mul(girth)).toVar()
            const room = b.mul(b).sub(a.mul(c).mul(4.0)).toVar()
            const root = sqrt(max(room, 0.0)).toVar()
            const q = b.add(select(b.greaterThanEqual(0.0), root, root.negate())).mul(-0.5).toVar()
            const away = (value: NF): NF => select(abs(value).greaterThan(0.00001), value, 0.00001) as NF
            const two = c.div(away(q)).toVar()
            // Along the cone's side, the other answer is at infinity
            const one = select(abs(a).greaterThan(0.00001), q.div(away(a)), two).toVar()
            const radius = (z: NF): NF => girth.add(swell.mul(toward.z).mul(z)) as NF
            const [near, back] = [max(one, two).toVar(), min(one, two).toVar()]
            // Where the slice opens away from the viewer, the nearer answer is on the cone's mirror image
            If(radius(near).lessThan(0.0), () => { near.assign(back) })
            If(radius(back).lessThan(0.0), () => { back.assign(near) })
            const [on, wide] = [float(0.0).toVar(), radius(near).toVar()]
            const depth = near.toVar()
            const placeOn = () => {
                const spot = vec3(gap, depth).toVar()
                const [begun, left] = [dot(spot, first.xyz).toVar(), dot(run.sub(spot), last.xyz).toVar()]
                on.assign(begun.div(max(begun.add(left), 0.001)))
                // SEAM overlaps the cuts, or rounding leaves pixels to neither piece
                return begun.greaterThanEqual(select(size.z.greaterThan(0.0), -SEAM, 0.0)).and(left.greaterThanEqual(select(extra.w.greaterThan(0.5), 0.0, -SEAM)))
            }
            const mine = room.greaterThanEqual(0.0).and(wide.greaterThan(0.0)).and(placeOn()).toVar()
            If(extra.w.greaterThan(0.5).and(mine.not()), () => {
                const past = cell.sub(end.zw).toVar()
                const left = size.y.mul(size.y).sub(dot(past, past)).toVar()
                const high = sqrt(max(left, 0.0)).toVar()
                const out = dot(past, toward.xy).add(high.mul(toward.z)).toVar()
                If(left.greaterThanEqual(0.0).and(out.greaterThanEqual(0.0)), () => {
                    mine.assign(true)
                    on.assign(out.div(slant.z).add(1.0))
                    wide.assign(size.y)
                    depth.assign(run.z.add(high))
                    back.assign(depth)
                })
            })
            If(mine.and(hidden(mix(first.w, last.w, clamp(on, 0.0, 1.0)) as unknown as NF).not()), () => {
                const lead = normalize(cross(toward, axis)).toVar()
                /* The way out from the axis, a unit vector */
                const outward = (z: NF): NV3 => {
                    const spot = vec3(gap, z).toVar()
                    return normalize(spot.sub(toward.mul(dot(spot, toward))).add(vec3(0.0, 0.0, 0.0001))) as NV3
                }
                const skin = (at: NV3): NV2 => vec2(dot(at, lead), dot(at, axis)).toVar()
                const facet = outward(depth).toVar()
                const front = skin(facet as unknown as NV3)
                const facing = clamp(facet.z.sub(swell.mul(toward.z)).div(sqrt(swell.mul(swell).add(1.0))), 0.0, 1.0).toVar()
                const place = clamp(on, 0.0, 1.0).toVar()
                const [far, lean] = [mix(extra.x, extra.y, on).toVar(), mix(slant.x, slant.y, place).toVar()]
                out.assign(look.paint({
                    along: clamp(mix(size.z, size.w, on), 0.0, 1.0).toVar(), far, across: front.x, front, back: skin(outward(back)), facing, wide, rank, lean,
                }, u))
                climb(far, front.x, lean)
                // `depth` counts from the piece's first end
                if (stand) tall!.assign(first.w.add(depth).add(stand.bend.mul(clamp(mix(size.z, size.w, on), 0.0, 1.0).oneMinus())))
            })
        }
        If(extra.z.greaterThan(1.5), () => {
            const disk = vec2(dot(cell, plane.xy), dot(cell, plane.zw)).toVar()
            const high = dot(disk, slope).mul(ball).toVar()
            If(hidden(high).not(), () => { out.assign(paintLanding(disk, rank, u, look.landing)) })
            tall?.assign(high)
        }).Else(slice)
        If(out.w.lessThan(0.5), () => { Discard() })
        if (stand) fragDepth.assign(standAt(stand, tall!)).toStack()
        return out
    })()
    const mesh = new Mesh(createSquares(), material)
    mesh.frustumCulled = false
    return {
        mesh, frame, ditherMode, amount, plane, slope, axis, ball, span,
        /* Pieces draw in the order given, so send the farthest first */
        write: (pieces: readonly Piece[], spot: Pick<Knot, 'x' | 'y' | 'half'> | null): void => {
            for (let i = 0; i <= PIECES; i += 1) {
                const [e, s, m, l] = [ends, sizes, more, slants].map((list) => list.array![i]) as [Vector4, Vector4, Vector4, Vector4]
                const piece = i < PIECES ? pieces[i] : undefined
                if (piece) {
                    const [a, b, last] = piece
                    const long = Math.max(0.01, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z))
                    e.set(a.x, a.y, b.x, b.y)
                    s.set(Math.max(THINNEST, a.half), Math.max(THINNEST, b.half), a.along, b.along)
                    m.set(a.far, b.far, 1, Number(last))
                    ;(joins[0].array![i] as Vector4).set(...a.join, a.z)
                    const cut = joins[1].array![i] as Vector4
                    if (last) cut.set((b.x - a.x) / long, (b.y - a.y) / long, (b.z - a.z) / long, b.z)
                    else cut.set(...b.join, b.z)
                    l.set(a.lean, b.lean, long, (b.z - a.z) / long)
                } else if (i === PIECES && spot) {
                    e.set(spot.x, spot.y, spot.x, spot.y)
                    s.set(Math.max(1.5, spot.half), Math.max(1.5, spot.half), 0, 0)
                    m.set(0, 0, 2, 0)
                } else { e.set(0, 0, 0, 0); m.set(0, 0, 0, 0) }
            }
        },
    }
}
export type Ribbon = ReturnType<typeof createRibbon>
