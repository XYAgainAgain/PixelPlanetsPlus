import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, float, step, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, spherify, tipGuard, tipMap, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* IceWorld.tscn's embedded lake shader; statement order follows Godot's fragment */

export interface LakesSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createLakesUniforms = (v: LayerValues, shared: LakesSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder1: uniform(v.lightBorder1 ?? 0.024),
    lightBorder2: uniform(v.lightBorder2 ?? 0.047),
    lakeCutoff: uniform(v.lakeCutoff ?? 0.55),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type LakesUniforms = ReturnType<typeof createLakesUniforms>

export const createLakesLayer = (v: LayerValues, u: LakesUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 3), v.noise ?? { hash: 43758.5453, tiling: 'planet' })
    const size = layerSize(v, 10.0)
    const timeSpeed = float(v.timeSpeed ?? 0.2)
    const rotationOffset = v.rotationOffset ?? 0.0

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'plain')

        uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
        // The circle mask comes from the rotated, pre-spherify uv, unlike every sibling
        const cutout = circleCutout(uv).toVar()
        // Back to the tilt alone, so the tip turns about the same axis as the sibling layers
        if (v.tip) uv.assign(rotateUv(tipMap(rotateUv(uv, float(-rotationOffset)), v.tip), float(rotationOffset)))
        else uv.assign(spherify(uv))

        const scrolled = uv.mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0))
        const lake = fbm(v.tip ? scrolled.add(tipGuard(size)) : scrolled, u.seed, size).toVar()

        // Godot's contrast step; the near-zero borders depend on it
        const dLight = light.distance.pow(2.0).mul(0.4).toVar()
        dLight.subAssign(dLight.mul(lake))

        const col = vec4(u.colors[0]).toVar()
        If(dLight.greaterThan(u.lightBorder1), () => { col.assign(u.colors[1]) })
        If(dLight.greaterThan(u.lightBorder2), () => { col.assign(u.colors[2]) })

        const alpha = step(u.lakeCutoff, lake).mul(cutout)
        return vec4(light.shade(col.xyz), alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
