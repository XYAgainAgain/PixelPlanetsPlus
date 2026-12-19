import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, bool, float, select, step, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, spherify, tipGuard, tipSphere, whereVisible, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { NF, UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* Rivers/LandRivers.gdshader; statement order follows Godot (spherify, d_light, then rotate). */

export interface LandRiversSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createLandRiversUniforms = (v: LayerValues, shared: LandRiversSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder1: uniform(v.lightBorder1 ?? 0.287),
    lightBorder2: uniform(v.lightBorder2 ?? 0.476),
    riverCutoff: uniform(v.riverCutoff ?? 0.368),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type LandRiversUniforms = ReturnType<typeof createLandRiversUniforms>

export const createLandRiversLayer = (v: LayerValues, u: LandRiversUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 6), v.noise ?? { hash: 15.5453, tiling: 'planet' })
    const size = layerSize(v, 4.6)
    const timeSpeed = float(v.timeSpeed ?? 0.1)
    const rotationOffset = v.rotationOffset ?? 0.0
    // Art px
    const ditherSize = v.ditherSize ?? 3.951

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const alpha = circleCutout(uv).toVar()

        // Unturned again after the tip, since the light reads the projected uv before the tilt
        if (v.tip) uv.assign(rotateUv(tipSphere(uv, u.rotation, v.tip), u.rotation.negate()))
        else uv.assign(spherify(uv))
        // Unlike PlanetLandmass, d_light samples the spherified uv, before the tilt
        const light = createLighting(uv, raw, u.pixels, u.rig, 'plain')
        uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))

        const origin = u.rig.relief.xy
        const scrolled = uv.mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0))
        const baseFbmUv = v.tip ? scrolled.add(tipGuard(size)) : scrolled
        return whereVisible(alpha, () => {
            const fbm1 = fbm(baseFbmUv, u.seed, size).toVar()
            const river = step(u.riverCutoff, fbm(baseFbmUv.add(fbm1.mul(6.0)), u.seed, size)).lessThan(fbm1.mul(0.5)).toVar()

            const dContrast = light.distance.pow(2.0).mul(0.4).toVar()
            const relief = (reach: number, dusk: number): NF => {
                const height = fbm(baseFbmUv.sub(origin.mul(reach).mul(fbm1)), u.seed, size).toVar()
                If(light.distance.greaterThan(u.lightBorder1), () => { height.mulAssign(1.05) })
                If(light.distance.greaterThan(u.lightBorder2), () => { height.mulAssign(dusk) })
                return height
            }
            const col = vec4(u.colors[0]).toVar()
            const settled = bool(false).toVar()
            If(river.not(), () => {
                If(relief(1.0, 1.3).add(dContrast).lessThan(fbm1), () => { settled.assign(true) }).Else(() => {
                    col.assign(u.colors[1])
                    settled.assign(relief(1.5, 1.4).add(dContrast).lessThan(fbm1))
                })
            })
            If(settled.not(), () => {
                const fbm4 = relief(2.0, 1.8)
                If(light.distance.lessThan(u.lightBorder1), () => { fbm4.mulAssign(0.9) })
                // Past border 2 the wide dither softens the relief, not the light; the fade gives back the rank's pixel of swing
                const fade = light.rank.mul(ditherSize).sub(light.rank.sub(0.5))
                const fadeEnd = u.lightBorder2.add(fade.div(u.pixels).mul(u.rig.seamShare))
                If(light.distance.greaterThan(u.lightBorder2).and(light.distance.lessThan(fadeEnd)), () => { fbm4.mulAssign(0.5) })

                const high = fbm4.add(dContrast).lessThan(fbm1.mul(1.5))
                col.assign(select(river, select(high, u.colors[4]!, u.colors[5]!), select(high, u.colors[2]!, u.colors[3]!)))
            })

            return vec4(light.shade(col.xyz), alpha.mul(col.w))
        })
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
