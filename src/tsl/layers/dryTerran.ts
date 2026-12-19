import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import {
    Fn, float, int, mix, pow, smoothstep, uniform, uniformArray, vec2, vec4,
} from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, posterizeClamp, rotateUv, spherify, tipGuard, tipSphere, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* DryTerran.tscn inline shader; statement order follows Godot. */

export interface DryTerranSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createDryTerranUniforms = (v: LayerValues, shared: DryTerranSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightDistance1: uniform(v.lightDistance1 ?? 0.362),
    lightDistance2: uniform(v.lightDistance2 ?? 0.525),
    // uniformArray, since the palette index is dynamic
    colors: uniformArray<'vec4'>(v.colors.map((c) => new Vector4(...c)), 'vec4'),
})
export type DryTerranUniforms = ReturnType<typeof createDryTerranUniforms>

export const createDryTerranLayer = (v: LayerValues, u: DryTerranUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 3), v.noise ?? { hash: 43758.5453, tiling: 'planet' })
    const size = layerSize(v, 8.0)
    const timeSpeed = float(v.timeSpeed ?? 0.1)
    const nColorsMinus1 = float((v.nColors ?? v.colors.length) - 1)

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const alpha = circleCutout(uv).toVar()

        // Unturned again after the tip, since the light reads the projected uv before the tilt
        if (v.tip) uv.assign(rotateUv(tipSphere(uv, u.rotation, v.tip), u.rotation.negate()))
        else uv.assign(spherify(uv))
        // Unlike PlanetUnder, light distance reads the spherified, pre-rotation uv
        const light = createLighting(uv, raw, u.pixels, u.rig, 'soft')
        uv.assign(rotateUv(uv, u.rotation))

        const scrolled = uv.mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0))
        const f = fbm(v.tip ? scrolled.add(tipGuard(size)) : scrolled, u.seed, size).toVar()

        const dLight = smoothstep(-0.3, 1.2, light.distance).toVar()
        // Feathered so posterization can't expose the circular seams
        const lightFeather = float(0.03)
        dLight.mulAssign(mix(0.9, 1.0, smoothstep(
            u.lightDistance1.sub(lightFeather), u.lightDistance1.add(lightFeather), dLight,
        )))
        dLight.mulAssign(mix(0.9, 1.0, smoothstep(
            u.lightDistance2.sub(lightFeather), u.lightDistance2.add(lightFeather), dLight,
        )))

        const c = dLight.mul(pow(f, 0.8)).mul(3.5).toVar()
        // Larger is darker here, so the bump falls as light.rank rises
        c.assign(mix(c, c.add(0.02).mul(1.05), float(1.0).sub(light.rank).mul(u.rig.seamShare)))

        const post = posterizeClamp(c, float(4.0), float(1.0))
        const col = vec4(u.colors.element(int(post.mul(nColorsMinus1))))
        return vec4(light.shade(col.xyz), alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
