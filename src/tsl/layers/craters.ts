import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import { Fn, If, Loop, ceil, float, floor, fract, int, length, mix, smoothstep, step, uniform, vec2, vec4 } from 'three/tsl'
import { circleCutout, layerSize, makeRand, roundedSize, pixelize, planetUv, rotateUv, spherify, tipSphere, whereVisible } from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { NF, NV2, NV3, UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* NoAtmosphere/Craters.gdshader; statement order follows Godot's fragment */

export interface CratersSharedUniforms {
    rotation: UF
    rig: LightRig
    seed: UV3
    pixels: UF
}

export const createCratersUniforms = (v: LayerValues, shared: CratersSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder: uniform(v.lightBorder ?? 0.465),
    keep: uniform(1.0),
    extra: uniform(0.0),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type CratersUniforms = ReturnType<typeof createCratersUniforms>

// Fields added on top of Godot's two at Cover 1
const MOST_FIELDS = 6

/* From coverStep: below the seed's cover Godot's two fields thin out; above it more join */
export const craterFields = (step: number): { keep: number, extra: number } =>
    ({ keep: Math.min(1, 1 + step), extra: Math.max(0, step) * MOST_FIELDS })

/* Without `crowds` the shader is exactly Godot's */
export const createCratersLayer = (v: LayerValues, u: CratersUniforms, crowds = false): Mesh => {
    const rand = makeRand(v.noise ?? { hash: 15.5453, tiling: 'simple' })
    const size = layerSize(v, 5.0)
    const timeSpeed = float(v.timeSpeed ?? 0.001)
    const rotationOffset = v.rotationOffset ?? 0.0
    const pixelScale = v.pixels / 100

    // smoothstep(0.9r, r, m), not common.ts's 0–r ramp
    const circleNoise = Fn(([uvIn, seed, sz, share]: [NV2, NV3, NF, NF]) => {
        const uv = vec2(uvIn).toVar()
        const uvY = floor(uv.y).toVar()
        uv.assign(vec2(uv.x.add(uvY.mul(0.31)), uv.y))
        const f = fract(uv)
        // Tipped rows can go negative; the hash wraps them, the 0.31 stagger keeps the raw row
        const period = roundedSize(sz).mul(2.0)
        const cell = (co: NV2): NV2 => v.tip ? co.sub(floor(co.div(period)).mul(period)) : co
        const h = rand(cell(vec2(floor(uv.x), uvY)), seed, sz)
        const m = length(f.sub(0.25).sub(h.mul(0.5)))
        const r = h.mul(0.25).max(0.000001)
        const ring = smoothstep(r.sub(r.mul(0.10)), r, m)
        if (!crowds) return ring
        const kept = ring.toVar()
        If(share.lessThan(1.0), () => {
            // Half a cell down the lattice, so cell size doesn't decide whether it stays
            kept.assign(mix(1.0, kept, step(rand(cell(vec2(floor(uv.x), uvY.add(0.5))), seed, sz), share)))
        })
        return kept
    })

    const crater = Fn(([uvIn, seed, sz, t]: [NV2, NV3, NF, NF]) => {
        const c = float(1.0).toVar()
        // Offset before time, as in Godot; the other order moves a pixel
        const field = (offset: NF | NV2, share: NF) => circleNoise(uvIn.mul(sz).add(offset).add(vec2(t, 0.0)), seed, sz, share)
        c.mulAssign(field(float(11.0), u.keep))
        c.mulAssign(field(float(12.0), u.keep))
        if (crowds) {
            Loop(int(ceil(u.extra)), ({ i }) => {
                // Fractional offsets keep fields off the same lattice rows
            c.mulAssign(field(vec2(float(i).mul(1.37), float(i).mul(0.61)).add(13.0), u.extra.sub(float(i))))
            })
        }
        return float(1.0).sub(c)
    })

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const pixels = u.pixels.mul(pixelScale).toVar()
        const uv = pixelize(raw, pixels).toVar()
        const light = createLighting(uv, raw, pixels, u.rig, 'plain')
        const alpha = circleCutout(uv).toVar()

        if (v.tip) uv.assign(tipSphere(uv, u.rotation, v.tip, rotationOffset))
        else {
            uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
            uv.assign(spherify(uv))
        }

        const t = u.time.mul(timeSpeed).toVar()
        const c1 = crater(uv, u.seed, size, t).toVar()
        alpha.mulAssign(step(0.5, c1))

        return whereVisible(alpha, () => {
            const c2 = crater(uv.add(u.rig.relief.xy.sub(0.5).mul(0.03)), u.seed, size, t).toVar()

            const col = vec4(u.colors[0]).toVar()
            If(c2.lessThan(c1.sub(float(0.5).sub(light.distance).mul(2.0))), () => { col.assign(u.colors[1]) })
            If(light.distance.greaterThan(u.lightBorder), () => { col.assign(u.colors[1]) })

            return vec4(light.shade(col.xyz), alpha.mul(col.w))
        })
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    // Off the art grid, texels fall on fragment edges, which a trimmed mesh would move
    return pixelScale === 1 ? createDiscMesh(material) : new Mesh(new PlaneGeometry(1, 1), material)
}
