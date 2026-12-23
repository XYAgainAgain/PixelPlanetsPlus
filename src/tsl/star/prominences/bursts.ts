import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import { Discard, Fn, If, abs, attribute, clamp, cross, depth, dot, float, floor, length, max, mix, normalize, positionGeometry, select, sign, smoothstep, vec2, vec3, vec4 } from 'three/tsl'
import type { NF, NV2, NV3 } from '../../common'
import { LAP, SEEN_FROM, discTall, edgeColor, facingAt, facingOf, flat, flowNoise, headOn, levelToArt, placeCorner, read, starToLevel, toDisc } from './parts'
import { ease, type Eruption } from './growth'
import { leapOf } from './shapes'
import type { FireKnobs } from '.'
import { artRank } from '../shape'
import type { StarShared } from '../uniforms'

// 7 seeded and 6 launched
const MOST = 13

export const createBursts = (u: StarShared, knobs: FireKnobs) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3))
    geometry.setIndex([0, 2, 1, 1, 2, 3])
    const make = (name: string): InstancedBufferAttribute => {
        const made = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
        geometry.setAttribute(name, made)
        return made
    }
    // Unit direction in the star's frame, and size in star radii
    const spots = make('burstAt')
    // Direction of one ground axis, and salt
    const ways = make('burstWay')
    // In sizes: the ring's radius, the core's, the torn hole's, and the ring's height
    const sizes = make('burstSize')
    // Light, tear, ring thickness in sizes, and clock
    const looks = make('burstLook')
    // Heat left after an early fade, 0–1
    const lefts = new InstancedBufferAttribute(new Float32Array(MOST), 1)
    geometry.setAttribute('burstLeft', lefts)
    geometry.instanceCount = 0

    const upright = (): NV3 => normalize(read('burstAt').xyz.div(vec3(1.0, u.squash, 1.0)))
    // The ground's middle and its normal, as seen
    const base = Fn(() => vec4(starToLevel(u, read('burstAt').xyz.mul(vec3(1.0, u.squash, 1.0))).xy, starToLevel(u, upright()).xy))()
    const axes = Fn(() => {
        const up = upright().toVar()
        const way = read('burstWay').xyz
        const one = normalize(way.sub(up.mul(dot(up, way)))).toVar()
        return vec4(starToLevel(u, one).xy, starToLevel(u, cross(up, one)).xy)
    })()
    const turned = Fn(() => headOn(facingOf(u, read('burstAt').xyz)))()

    const corner = Fn(() => {
        const size = read('burstSize')
        const scale = read('burstAt').w
        const middle = base.xy.add(base.zw.mul(size.w).mul(scale).mul(0.65))
        const room = max(size.x.mul(1.6).add(read('burstLook').z.mul(1.5)), size.y.mul(1.7)).add(size.w.mul(0.36))
        const margin = room.mul(scale).mul(u.outline.add(1.0)).add(u.outline.mul(size.w.mul(scale).add(1.0))).mul(u.pixels).mul(0.5).add(2.0).add(knobs.slack).toVar()
        const art = levelToArt(u, middle).toVar()
        return select(turned.greaterThan(0.01), mix(floor(art.sub(margin)), floor(art.add(margin)).add(1.0), positionGeometry.xy), vec2(0.0))
    })()
    const { raw, position } = placeCorner(u, corner)
    const seen = flat(base)
    const plane = flat(axes)
    const spot = flat(Fn(() => vec4(read('burstAt').w, read('burstWay').w, turned, attribute<'float'>('burstLeft', 'float')))())
    const size = flat(read('burstSize'))
    const look = flat(read('burstLook'))

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = position

    const [white, bright] = u.colors
    const ember = u.colors[10]!
    material.fragmentNode = Fn(() => {
        const texel = floor(raw.mul(u.frame)).toVar()
        const rank = artRank(u, raw).toVar()
        const { disc, swell } = toDisc(u, texel)
        const level = disc.mul(vec2(1.0, discTall(u))).div(swell()).sub(seen.xy).div(spot.x).toVar()
        const area = plane.x.mul(plane.w).sub(plane.y.mul(plane.z)).toVar()
        const over = sign(area).div(max(abs(area), 0.05)).toVar()
        // Screen → the plane `lift` above the ground, in sizes
        const onPlane = (lift: NF): NV2 => {
            const p = level.sub(seen.zw.mul(lift)).toVar()
            return vec2(p.x.mul(plane.w).sub(p.y.mul(plane.z)), p.y.mul(plane.x).sub(p.x.mul(plane.y))).mul(over)
        }
        const salt = spot.y
        const age = look.w
        const ring = onPlane(size.w).toVar()
        const core = onPlane(size.w.mul(0.3)).toVar()
        const far = length(ring).toVar()
        const way = ring.div(max(far, 0.0001)).toVar()
        const close = length(core).toVar()
        const turn = core.div(max(close, 0.0001))
        const petal = flowNoise(way.mul(1.9).add(vec2(LAP + 0.37, 20.71)), salt).sub(0.5).toVar()
        const frill = flowNoise(way.mul(5.5).add(vec2(LAP + 0.23, age.mul(2.0).add(40.41))), salt.add(1.0)).sub(0.5).toVar()
        const grit = flowNoise(ring.mul(13.0).add(vec2(LAP, age.mul(3.0).add(80.0))), salt.add(2.0)).sub(0.5).mul(smoothstep(30.0, 120.0, spot.x.mul(u.pixels))).toVar()
        const clump = flowNoise(ring.mul(5.0).add(vec2(LAP, 120.0)), salt.add(3.0)).sub(0.5).toVar()

        const reach = max(size.x.mul(petal.mul(0.75).add(frill.mul(0.35)).add(1.0)), 0.001).toVar()
        const off = far.sub(reach).div(look.z.mul(petal.mul(0.8).add(1.0))).toVar()
        // Keeps `front` below 0 until the ring leaves the core, so noise alone never lights a pixel
        const born = smoothstep(0.05, 0.16, size.x).toVar()
        const front = float(1.0).sub(off.mul(off)).sub(float(1.0).sub(born).mul(2.0)).toVar()
        const share = far.div(reach).toVar()
        const trail = frill.mul(3.4).sub(0.35).mul(smoothstep(0.25, 0.95, share)).sub(smoothstep(0.92, 1.05, share).mul(4.0)).sub(float(1.0).sub(smoothstep(0.12, 0.3, size.x)).mul(3.0))
        // By angle around the core, because the ring's middle moves once it lifts off
        const lobe = flowNoise(turn.mul(3.2).add(vec2(LAP + 0.61, age.mul(2.0).add(160.37))), salt.add(4.0)).sub(0.5).toVar()
        const edge = close.div(size.y.mul(lobe.mul(1.1).add(grit.mul(0.5)).add(1.0))).toVar()
        const hole = float(1.0).sub(smoothstep(size.z.mul(0.55), size.z.mul(1.25).add(0.001), close.mul(clump.mul(0.6).add(lobe.mul(1.4)).add(grit.mul(0.5)).add(1.0)))).mul(smoothstep(0.0, 0.05, size.z))
        const ball = float(1.0).sub(edge.mul(edge)).mul(1.35).sub(hole.mul(3.0)).sub(look.y.mul(1.5))
        const fibers = flowNoise(way.mul(15.0).add(vec2(LAP + 0.13, far.mul(3.0).sub(age.mul(4.0)).add(200.19))), salt.add(5.0)).sub(0.5).mul(smoothstep(60.0, 300.0, spot.x.mul(u.pixels)))
        const heat = max(max(front, max(trail.mul(0.7).sub(look.y.mul(1.2)), ball)), -1.0).mul(max(look.x, 0.3)).add(fibers.mul(smoothstep(0.1, 0.4, far)).mul(float(1.0).sub(look.y).max(0.0)).mul(0.65)).add(grit.mul(look.x.mul(0.35).add(0.2))).toVar()
        heat.subAssign(look.y.mul(float(1.0).sub(petal.mul(1.4)).sub(clump.mul(0.35))))
        heat.subAssign(float(1.0).sub(smoothstep(0.05, 0.6, spot.z)).mul(1.9))
        // Last, so the noise brightens with the rest
        heat.mulAssign(smoothstep(0.0, 0.2, age).mul(spot.w))

        If(heat.mul(4.6).lessThan(0.6), () => { Discard() })
        const step = max(floor(heat.mul(4.6).add(0.4).add(rank.sub(0.5).mul(knobs.hatch))), 1.0).toVar()
        const color = vec4(edgeColor(u, knobs.soft, float(0.0), rank, step), 1.0).toVar()
        // Skips the surface's color, which vanishes against the disc
        If(step.greaterThanEqual(2.0), () => { color.assign(ember) })
        If(step.greaterThanEqual(4.0), () => { color.assign(bright!) })
        If(step.greaterThanEqual(5.0), () => { color.assign(white!) })
        depth.assign(float(0.7).sub(clamp(heat.mul(0.3), 0.0, 0.5))).toStack()
        return vec4(color.xyz, 1.0)
    })()

    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    let count = 0
    return {
        mesh,
        clear: (): void => { count = 0 },
        add: (e: Eruption, clock: number, fade = 0): void => {
            // Past this only specks are left
            if (count >= MOST || clock > 0.91 || facingAt(u, e.at) < SEEN_FROM) return
            const leap = leapOf(clock)
            const spent = ease(0.48, 0.97, clock)
            const swelled = ease(0, 0.4, clock)
            spots.array.set([...e.at, e.top], count * 4)
            ways.array.set([...e.along, e.salt], count * 4)
            sizes.array.set([0.04 + 0.62 * leap, 0.05 + 0.13 * swelled + 0.13 * leap, 0.27 * ease(0.42, 0.85, clock), 0.1 * swelled + 0.4 * leap], count * 4)
            looks.array.set([swelled * (1.15 - 0.7 * spent) * (1 - 0.6 * fade), 0.85 * Math.pow(spent, 1.3) + 2.4 * Math.max(fade * fade, ease(0.78, 0.92, clock)), 0.035 + 0.05 * swelled + 0.02 * leap, clock], count * 4)
            lefts.array[count] = 1 - ease(0.8, 1, fade)
            count += 1
        },
        send: (): void => {
            geometry.instanceCount = count
            if (count === 0) return
            for (const each of [spots, ways, sizes, looks, lefts]) each.needsUpdate = true
        },
    }
}
