import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import {
    Fn, If, Loop, ceil, distance, float, floor, fract, int, length, max, mix, smoothstep, step, uniform, vec2, vec4,
} from 'three/tsl'
import { layerOctaves, makeFbm, makeRand, pixelize, planetUv, rotateUv, whereVisible } from '../common'
import { createLighting } from '../lighting'
import { RELIEF_SEAM, type LightRig } from '../lightRig'
import type { NF, NV2, UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* Asteroids.gdshader: no spherify or circle cutout; the stepped noise is the silhouette */

// Noise units per quad unit of distance
const BRIGHTNESS_TO_RELIEF = 0.3
// Bias past which a crater's floor and shadow move one palette slot
const CRATER_SHIFT = 0.04
// The rock exists where noise minus center distance passes the cutoff; past the neutral depth it reads raised
export const ROCK_CUTOFF = 0.2
const NEUTRAL_DEPTH = 0.3
// Quad units: a light this near brightens the rock under it
const POOL_RADIUS = 0.2
const POOL_RELIEF = 0.2

export interface AsteroidSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createAsteroidUniforms = (v: LayerValues, shared: AsteroidSharedUniforms) => ({
    ...shared,
    size: uniform(v.size ?? 5.294),
    // Radians, on top of the tilt
    spin: uniform(0.0),
    // Raises the noise until the rock is visible
    lift: uniform(0.0),
    // Mirrors keep and extra in craters.ts
    keep: uniform(1.0),
    extra: uniform(0.0),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type AsteroidUniforms = ReturnType<typeof createAsteroidUniforms>

export const createAsteroidLayer = (v: LayerValues, u: AsteroidUniforms): Mesh => {
    const spec = v.noise ?? { hash: 15.5453, tiling: 'none' as const }
    const noise = makeFbm(layerOctaves(v, 2), spec)
    const fbm = (uv: NV2): NF => v.nodes ? noise(uv, u.seed, size).add(u.lift) : noise(uv, u.seed, size)
    const rand = makeRand(spec)
    const size = v.nodes ? u.size.div(v.nodes.scale) : u.size

    // Mirrors circleNoise in craters.ts
    const circleNoise = Fn(([uvIn, share]: [NV2, NF]) => {
        const uv = vec2(uvIn).toVar()
        const uvY = floor(uv.y).toVar()
        uv.assign(vec2(uv.x.add(uvY.mul(0.31)), uv.y))
        const f = fract(uv)
        const h = rand(vec2(floor(uv.x), uvY), u.seed, size)
        const m = length(f.sub(0.25).sub(h.mul(0.5)))
        const r = h.mul(0.25).max(0.000001)
        const ring = smoothstep(r.sub(r.mul(0.10)), r, m).toVar()
        If(share.lessThan(1.0), () => {
            ring.assign(mix(1.0, ring, step(rand(vec2(floor(uv.x), uvY.add(0.5)), u.seed, size), share)))
        })
        return ring
    })

    const crater = Fn(([uvIn]: [NV2]) => {
        const c = float(1.0).toVar()
        const at = uvIn.mul(size).toVar()
        c.mulAssign(circleNoise(at.add(11.0), u.keep))
        c.mulAssign(circleNoise(at.add(12.0), u.keep))
        Loop(int(ceil(u.extra)), ({ i }) => {
            c.mulAssign(circleNoise(at.add(vec2(float(i).mul(1.37), float(i).mul(0.61)).add(13.0)), u.extra.sub(float(i))))
        })
        return float(1.0).sub(c)
    })

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'none', true)
        const origin = u.rig.relief.xy
        const d = distance(uv, vec2(0.5)).toVar()

        const angle = u.rotation.add(u.spin).toVar()
        uv.assign(rotateUv(uv, angle))
        // Lights stay put as the rock turns, so their direction turns with the samples
        const toLight = rotateUv(origin, angle).sub(0.5).toVar()

        const n = fbm(uv.mul(size)).toVar()
        const nStep = step(ROCK_CUTOFF, n.sub(d)).toVar()

        return whereVisible(nStep, () => {
            const n2 = fbm(uv.mul(size).add(toLight.mul(0.5))).toVar()

            const n2Step = step(ROCK_CUTOFF, n2.sub(d)).toVar()

            // Centered or opposing lights put both probes at one spot, so depth stands in for relief
            const form = float(NEUTRAL_DEPTH).sub(n.sub(d)).mul(u.rig.relief.w)
            const pool = max(float(1.0).sub(light.mean.div(POOL_RADIUS)), 0.0).mul(POOL_RELIEF)
            const bias = light.distance.sub(light.mean).mul(BRIGHTNESS_TO_RELIEF).add(form).sub(pool).toVar()
            const relief = n2Step.add(n2).sub(nStep.add(n)).add(bias).toVar()

            const c1 = crater(uv).toVar()
            const c2 = crater(uv.add(toLight.mul(0.03))).toVar()

            const seam = u.rig.relief.z
            const reach = light.rank.mul(seam).sub(max(seam.sub(RELIEF_SEAM), 0.0).mul(0.5)).toVar()
            // 0 light, 1 middle, 2 dark
            const slot = float(1.0).toVar()
            If(relief.lessThan(reach.sub(0.06)), () => { slot.assign(0.0) })
            If(relief.greaterThan(float(0.05).sub(reach)), () => { slot.assign(2.0) })
            const shift = step(CRATER_SHIFT, bias.add(reach)).sub(step(CRATER_SHIFT, bias.negate().add(reach)))
            If(c1.greaterThan(0.4), () => { slot.assign(float(1.0).add(shift)) })
            If(c2.lessThan(c1), () => { slot.assign(float(2.0).add(shift)) })
            If(u.rig.slots[0]!.place.z.lessThanEqual(0.0), () => { slot.assign(2.0) })

            const col = vec4(u.colors[1]).toVar()
            If(slot.lessThan(0.5), () => { col.assign(u.colors[0]) })
            If(slot.greaterThan(1.5), () => { col.assign(u.colors[2]) })
            return vec4(light.shade(col.xyz), nStep.mul(col.w))
        })
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return new Mesh(new PlaneGeometry(1, 1), material)
}
