import { BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import { Discard, Fn, If, abs, attribute, clamp, depth, dot, float, floor, fract, int, max, min, mix, positionGeometry, select, sqrt, uniform, varying, vec3, vec4 } from 'three/tsl'
import type { NF, NV2, NV4 } from '../common'
import { ditherRank } from '../lighting'
import { EYE, RANK, type PulsarUniforms } from './body'

// Floats: x, y, and z in the magnetic frame, and the place along the stroke, 0–1
const END = 4
// From EYE, anything inside this ball lands inside the quad
const FARTHEST = 0.92
const MOST_COPIES = 6

export interface StrokeHost extends Pick<PulsarUniforms,
    'pixels' | 'frame' | 'texelArt' | 'samples' | 'ditherMode' | 'ditherCropOffset' | 'star' | 'ring' | 'tube' | 'magneticX' | 'magneticY' | 'magneticZ'> {
    // Core, field, middle, deep, and spark
    readonly strokeColors: PulsarUniforms['colors']
}

/* `depthAt` takes a piece's height toward the viewer, in shares of Pixels; without it, depth is the paint order */
export const createStrokes = (u: StrokeHost, most: number, moving: boolean, depthAt?: (height: NF) => NF) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3))
    geometry.setIndex([0, 2, 1, 1, 2, 3])
    const make = (name: string): InstancedBufferAttribute => {
        const made = new InstancedBufferAttribute(new Float32Array(most * END), END)
        if (moving) made.setUsage(DynamicDrawUsage)
        geometry.setAttribute(name, made)
        return made
    }
    const from = make('strokeStart')
    const to = make('strokeEnd')
    // Rest light, spark light, spark place at loop start, and width
    const look = make('strokeLook')
    geometry.instanceCount = 0

    const run = uniform(0.0)
    // A spark lights 1/tail of its stroke
    const tail = uniform(2.2)
    // A fast spin draws one copy per share of the exposure
    const copy = uniform(0, 'int').onObjectUpdate(({ object }) => object?.userData['copy'] as number)
    const copies = uniform(1, 'int')
    const along = float(copy).add(0.5).div(float(copies)).mul(float(u.samples)).toVar()
    const pose = int(floor(along)).toVar()
    const middle = along.sub(floor(along)).toVar()

    const grid = u.pixels.mul(u.frame)

    const read = (name: string): NV4 => attribute<'vec4'>(name, 'vec4') as NV4
    const project = (end: NV4): NV4 => {
        const q = u.magneticX.between(pose, middle).mul(end.x).add(u.magneticY.between(pose, middle).mul(end.y)).add(u.magneticZ.between(pose, middle).mul(end.z)).toVar()
        const spot = q.xy.div(float(1.0).sub(q.z.div(EYE))).toVar()
        return vec4(spot.x.mul(u.pixels).add(grid.mul(0.5)), grid.mul(0.5).sub(spot.y.mul(u.pixels)), q.z, end.w)
    }
    const half = (width: NF): NF => max(width.mul(u.pixels).mul(0.5), u.texelArt.mul(0.5))
    const flat = (node: NV4): NV4 => varying(node).setInterpolation('flat') as unknown as NV4
    const a = flat(Fn(() => project(read('strokeStart')))())
    const b = flat(Fn(() => project(read('strokeEnd')))())
    const style = flat(read('strokeLook'))

    const material = new MeshBasicNodeMaterial({ transparent: true })
    const corner = Fn(() => {
        const one = project(read('strokeStart')).toVar()
        const two = project(read('strokeEnd')).toVar()
        const margin = half(read('strokeLook').w).add(u.texelArt).toVar()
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
        const spent = fract(mix(a.w, b.w, t).sub(run).sub(style.z))
        const comet = max(spent.mul(tail).add(float(1.0).sub(tail)), 0.0)
        const near = clamp(z.div(u.ring.add(u.tube)).mul(0.5).add(0.5), 0.0, 1.0).toVar()
        const edge = select(thin, 0.0, reach.mul(1.2))
        const light = style.x.mul(mix(0.45, 1.25, near)).add(comet.mul(style.y).mul(mix(0.6, 1.1, near))).sub(edge)
        const level = floor(light.mul(3.0).add(rank.sub(0.5).mul(0.6))).toVar()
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

    const meshes = Array.from({ length: MOST_COPIES }, (_, i) => {
        const mesh = new Mesh(geometry, material)
        mesh.userData['copy'] = i
        mesh.frustumCulled = false
        return mesh
    })
    let count = 0
    return {
        meshes,
        run,
        tail,
        show: (samples: number, frame: number, on: boolean): void => {
            const shown = Math.min(samples, MOST_COPIES)
            copies.value = shown
            meshes.forEach((mesh, i) => {
                mesh.visible = on && count > 0 && i < shown
                mesh.scale.setScalar(frame)
            })
        },
        clear: (): void => { count = 0 },
        add: (points: readonly number[], rest: number, sparks: number, start: number, width: number): void => {
            const pieces = points.length / 3 - 1
            const pull = (i: number): number => Math.min(1, FARTHEST / Math.hypot(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!))
            for (let i = 0; i < pieces && count < most; i += 1, count += 1) {
                const [near, far] = [pull(i), pull(i + 1)]
                from.array.set([points[i * 3]! * near, points[i * 3 + 1]! * near, points[i * 3 + 2]! * near, i / pieces], count * END)
                to.array.set([points[i * 3 + 3]! * far, points[i * 3 + 4]! * far, points[i * 3 + 5]! * far, (i + 1) / pieces], count * END)
                look.array.set([rest, sparks, start, width], count * END)
            }
        },
        send: (): void => {
            geometry.instanceCount = count
            for (const each of [from, to, look]) {
                each.clearUpdateRanges()
                each.addUpdateRange(0, count * END)
                each.needsUpdate = true
            }
        },
    }
}
export type Strokes = ReturnType<typeof createStrokes>
