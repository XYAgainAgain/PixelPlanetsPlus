import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, cos, float, mix, sin, step, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, spherify, tipGuard, tipSphere, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* LavaWorld/Rivers.gdshader; statement order follows Godot's fragment */

// River noise cells per bend-noise cell; at 0.5 one loop (2 × size) is exactly one wrap
export const RIVER_SCALE = 0.5
// River noise cells
export const RIVER_BEND = 1.5

export interface LavaRiversSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createLavaRiversUniforms = (v: LayerValues, shared: LavaRiversSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder1: uniform(v.lightBorder1 ?? 0.019),
    lightBorder2: uniform(v.lightBorder2 ?? 0.036),
    riverCutoff: uniform(v.riverCutoff ?? 0.579),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type LavaRiversUniforms = ReturnType<typeof createLavaRiversUniforms>

export const createLavaRiversLayer = (v: LayerValues, u: LavaRiversUniforms): Mesh => {
    const spec = v.noise ?? { hash: 15.5453, tiling: 'planet' as const }
    const fbm = makeFbm(layerOctaves(v, 4), spec)
    const rivers = makeFbm(layerOctaves(v, 4), { ...spec, tiling: 'doubling' })
    const size = layerSize(v, 10.0)
    const timeSpeed = float(v.timeSpeed ?? 0.2)
    const rotationOffset = v.rotationOffset ?? 0.0

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'plain')
        const alpha = circleCutout(uv).toVar()

        if (v.tip) uv.assign(tipSphere(uv, u.rotation, v.tip, rotationOffset))
        else {
            uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
            uv.assign(spherify(uv))
        }

        const scrolled = uv.mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0))
        const base = (v.tip ? scrolled.add(tipGuard(size)) : scrolled).toVar()
        const bend = fbm(base, u.seed, size).mul(2 * Math.PI).toVar()
        // Godot reads fbm(uv + fbm1 * 2.5), fixed to the screen; this scrolls and bends around an arc
        const riverFbm = rivers(base.mul(RIVER_SCALE).add(vec2(cos(bend), sin(bend)).mul(RIVER_BEND)), u.seed, size).toVar()

        // Godot's d_light contrast step, using the pre-step river fbm
        const dLight = light.distance.pow(2.0).mul(0.4).toVar()
        dLight.subAssign(dLight.mul(riverFbm))

        riverFbm.assign(step(u.riverCutoff, riverFbm))

        const col = vec4(u.colors[0]).toVar()
        If(dLight.greaterThan(u.lightBorder1), () => { col.assign(u.colors[1]) })
        If(dLight.greaterThan(u.lightBorder2), () => { col.assign(u.colors[2]) })

        // Godot's double step, kept verbatim; a no-op for a cutoff in (0, 1]
        alpha.mulAssign(step(u.riverCutoff, riverFbm))
        // Half the light color, so blue light can't turn lava to mud
        return vec4(mix(col.xyz, light.shade(col.xyz), 0.5), alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
