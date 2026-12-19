import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, float, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, roundedSize, spherify, tipGuard, tipMap, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* NoAtmosphere/NoAtmosphere.gdshader; statement order follows Godot's fragment */

export interface GroundSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createGroundUniforms = (v: LayerValues, shared: GroundSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder1: uniform(v.lightBorder1 ?? 0.4),
    lightBorder2: uniform(v.lightBorder2 ?? 0.6),
    // Godot's inline 0.3
    lightIntensity: uniform(0.3),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type GroundUniforms = ReturnType<typeof createGroundUniforms>

export const createGroundLayer = (v: LayerValues, u: GroundUniforms): Mesh => {
    const spec = v.noise ?? { hash: 15.5453, tiling: 'simple' as const }
    const fbm = makeFbm(layerOctaves(v, 4), spec)
    const warp = makeFbm(layerOctaves(v, 4), { ...spec, tiling: 'doubling' })
    const size = layerSize(v, 8.0)
    const timeSpeed = float(v.timeSpeed ?? 0.4)

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'seam')
        const alpha = circleCutout(uv).toVar()

        uv.assign(rotateUv(uv, u.rotation))

        // Godot's flat ground trails the craters at half speed; spherified, the factors of 2 keep its feature size at the center
        const projected = v.tip ? tipMap(uv, v.tip) : spherify(uv)
        const scrolled = projected.mul(2.0).sub(0.5).mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed).mul(2.0), size) : u.time.mul(timeSpeed).mul(2.0), 0.0))
        const ground = (v.tip ? scrolled.add(tipGuard(size)) : scrolled).toVar()
        // Scrolls with the ground, unlike Godot's screen-fixed fbm(uv) warp
        const fbm1 = warp(ground.div(roundedSize(size)), u.seed, float(2.0))
        const d = light.distance.add(fbm(ground.add(fbm1), u.seed, size).mul(u.lightIntensity)).toVar()

        const col = vec4(u.colors[0]).toVar()
        If(d.greaterThan(u.lightBorder1), () => { col.assign(u.colors[1]) })
        If(d.greaterThan(u.lightBorder2), () => { col.assign(u.colors[2]) })

        return vec4(light.shade(col.xyz), alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
