import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, float, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, spherify, tipGuard, tipSphere, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* LandMasses/PlanetUnder.gdshader; statement order follows Godot's fragment */

export interface SharedPlanetUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createPlanetUnderUniforms = (v: LayerValues, shared: SharedPlanetUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder1: uniform(v.lightBorder1 ?? 0.4),
    lightBorder2: uniform(v.lightBorder2 ?? 0.6),
    // Godot's inline 0.3
    lightIntensity: uniform(0.3),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type PlanetUnderUniforms = ReturnType<typeof createPlanetUnderUniforms>

export const createPlanetUnderLayer = (v: LayerValues, u: PlanetUnderUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 3), v.noise ?? { hash: 15.5453, tiling: 'planet' })
    const size = layerSize(v, 5.228)
    const timeSpeed = float(v.timeSpeed ?? 0.1)

    const fragment = Fn(() => {
        // TSL inlines lazily: freeze pre-mutation reads with .toVar() or they evaluate post-spherify (full square)
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'seam')
        const alpha = circleCutout(uv).toVar()

        if (v.tip) uv.assign(tipSphere(uv, u.rotation, v.tip))
        else {
            uv.assign(spherify(uv))
            uv.assign(rotateUv(uv, u.rotation))
        }

        const scrolled = uv.mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0))
        const d = light.distance.add(
            fbm(v.tip ? scrolled.add(tipGuard(size)) : scrolled, u.seed, size)
                .mul(u.lightIntensity)).toVar()

        const col = vec4(u.colors[0]).toVar()
        If(d.greaterThan(u.lightBorder1), () => { col.assign(u.colors[1]) })
        If(d.greaterThan(u.lightBorder2), () => { col.assign(u.colors[2]) })

        return vec4(light.shade(col.xyz), alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
