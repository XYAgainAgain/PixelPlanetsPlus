import { MeshBasicNodeMaterial } from 'three/webgpu'
import { Discard, Fn, If, abs, clamp, depth, dot, float, floor, int, max, min, mix, positionGeometry, select, sqrt, varying, vec3, vec4 } from 'three/tsl'
import { createStrokes as createShared } from '../../shared/pulsar/strokes.js'
import type { NF, NV2, NV4 } from '../common'
import { ditherRank } from '../lighting'
import { EYE, RANK, type PulsarUniforms } from './body'

// From EYE, anything inside this ball lands inside the quad
const FARTHEST = 0.92

export interface StrokeHost extends Pick<PulsarUniforms,
    'pixels' | 'frame' | 'texelArt' | 'samples' | 'ditherMode' | 'star' | 'ring' | 'tube' | 'magneticX' | 'magneticY' | 'magneticZ'> {
    readonly ditherCropOffset: NF | NV2
    // Core, field, middle, deep, and spark
    readonly strokeColors: PulsarUniforms['colors']
}

export interface StrokeEdits {
    /* Moves an end of a piece after the axes have turned it; `w` is its place along the stroke */
    readonly ride?: (end: NV4) => NV4
    /* Changes the light at a place along the stroke, 0–1 */
    readonly shade?: (value: NF, place: NF) => NF
}

/* `depthAt` takes a piece's height toward the viewer, in shares of Pixels; without it, depth is the paint order */
export const createStrokes = (
    u: StrokeHost, most: number, moving: boolean, depthAt?: (height: NF) => NF, { ride = (end) => end, shade = (value) => value }: StrokeEdits = {},
) => {
    const grid = u.pixels.mul(u.frame)

    const project = (end: NV4): NV4 => {
        const q = ride(end).toVar()
        const spot = q.xy.div(float(1.0).sub(q.z.div(EYE))).toVar()
        return vec4(spot.x.mul(u.pixels).add(grid.mul(0.5)), grid.mul(0.5).sub(spot.y.mul(u.pixels)), q.z, q.w)
    }
    const half = (width: NF): NF => max(width.mul(u.pixels).mul(0.5), u.texelArt.mul(0.5))
    const strokes = createShared({
        most, moving, samples: u.samples, field: u.ring.add(u.tube), farthest: FARTHEST,
        axesAt: (pose, share) => ({ x: u.magneticX.between(pose, share), y: u.magneticY.between(pose, share), z: u.magneticZ.between(pose, share) }),
    }, ({ startOf, endOf, look, copy, copies, valueOf }) => {
        const flat = (node: NV4): NV4 => varying(node).setInterpolation('flat') as unknown as NV4
        const a = flat(Fn(() => project(startOf()))())
        const b = flat(Fn(() => project(endOf()))())
        const style = flat(look)

        const material = new MeshBasicNodeMaterial({ transparent: true })
        const corner = Fn(() => {
            const one = project(startOf()).toVar()
            const two = project(endOf()).toVar()
            const margin = half(look.w).add(u.texelArt).toVar()
            return mix(floor(min(one.xy, two.xy).sub(margin)), floor(max(one.xy, two.xy).add(margin)).add(1.0), positionGeometry.xy)
        })()
        const raw = varying(corner.div(grid)) as unknown as NV2
        material.positionNode = Fn(() => {
            const at = corner.div(grid).toVar()
            return vec3(at.x.sub(0.5), float(0.5).sub(at.y), 0.0)
        })()

        const [core, field, fieldMiddle, fieldDeep, spark] = u.strokeColors
        material.fragmentNode = Fn(() => {
            const texel = floor(raw.mul(grid)).add(0.5).toVar()
            const way = b.xy.sub(a.xy).toVar()
            const to = texel.sub(a.xy).toVar()
            const wide = half(style.w).toVar()
            const thin = wide.lessThan(u.texelArt.mul(0.8)).toVar()
            const safe = (value: NF): NF => select(abs(value).lessThan(0.001), float(0.001), value)
            const t = clamp(select(thin,
                select(abs(way.x).greaterThanEqual(abs(way.y)), to.x.div(safe(way.x)), to.y.div(safe(way.y))),
                dot(to, way).div(max(dot(way, way), 0.0001))), 0.0, 1.0).toVar()
            const on = a.xy.add(way.mul(t)).toVar()
            const gap = texel.sub(on).toVar()
            // A thin stroke takes exactly one pixel per column or row
            const reach = select(thin, max(abs(gap.x), abs(gap.y)).div(u.texelArt), sqrt(dot(gap, gap)).div(wide).mul(0.5)).toVar()
            If(reach.greaterThan(0.5), () => { Discard() })

            const z = mix(a.z, b.z, t).toVar()
            const spot = texel.sub(grid.mul(0.5)).div(u.pixels).toVar()
            const cover = u.star.mul(u.star).sub(dot(spot, spot)).toVar()
            If(cover.greaterThan(0.0).and(z.lessThan(sqrt(max(cover, 0.0)))), () => { Discard() })

            // Mirrors the body's rank and pose pick
            const rank = ditherRank(raw, grid.div(u.texelArt), u.ditherMode, u.ditherCropOffset).toVar()
            If(int(floor(rank.mul(0.999).mul(float(copies)))).notEqual(copy), () => { Discard() })
            const at = mix(a.w, b.w, t)
            const value = shade(valueOf(style, at, z, select(thin, 0.0, reach.mul(1.2))), at)
            const level = floor(value.add(rank.sub(0.5).mul(0.6))).toVar()
            If(level.lessThan(1.0), () => { Discard() })
            const color = vec4(fieldDeep!).toVar()
            const order = depthAt ? null : float(RANK.fieldDeep + 0.03).toVar()
            const put = (least: number, paint: typeof core, at: number): void => {
                If(level.greaterThanEqual(least), () => { color.assign(paint!); order?.assign(at) })
            }
            put(2, fieldMiddle, RANK.fieldMiddle)
            put(3, field, RANK.field)
            put(4, spark, RANK.spark)
            put(6, core, RANK.core)
            if (order) If(cover.greaterThan(0.0), () => { order.assign(max(order, RANK.star + 0.05)) })
            depth.assign(order ? float(1.0).sub(order) : depthAt!(a.z.add(b.z).mul(0.5))).toStack()
            return vec4(color.xyz, 1.0)
        })()

        return material
    })
    return {
        ...strokes,
        show: (samples: number, frame: number, on: boolean): void => {
            strokes.show(samples, on)
            for (const mesh of strokes.meshes) mesh.scale.setScalar(frame)
        },
    }
}
export type Strokes = ReturnType<typeof createStrokes>
