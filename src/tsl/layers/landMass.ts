import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, float, step, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, spherify, tipGuard, tipSphere, whereVisible, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { NF, UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* LandMasses/PlanetLandmass.gdshader; statement order follows Godot: rotate, then spherify, unlike PlanetUnder */

export interface LandmassSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createLandmassUniforms = (v: LayerValues, shared: LandmassSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    lightBorder1: uniform(v.lightBorder1 ?? 0.32),
    lightBorder2: uniform(v.lightBorder2 ?? 0.534),
    landCutoff: uniform(v.landCutoff ?? 0.633),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type LandmassUniforms = ReturnType<typeof createLandmassUniforms>

export const createLandmassLayer = (v: LayerValues, u: LandmassUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 6), v.noise ?? { hash: 15.5453, tiling: 'planet' })
    const size = layerSize(v, 4.292)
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

        // The relief offset scales with the absolute light uv; a normalized direction moves the terrain
        const origin = u.rig.relief.xy
        const scrolled = uv.mul(size).add(vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0))
        const baseFbmUv = v.tip ? scrolled.add(tipGuard(size)) : scrolled
        const fbm1 = fbm(baseFbmUv, u.seed, size).toVar()
        alpha.mulAssign(step(u.landCutoff, fbm1))

        return whereVisible(alpha, () => {
            const dContrast = light.distance.pow(2.0).mul(0.1).toVar()
            const relief = (reach: number, dusk: number): NF => {
                const height = fbm(baseFbmUv.sub(origin.mul(reach).mul(fbm1)), u.seed, size).toVar()
                If(light.distance.greaterThan(u.lightBorder1), () => { height.mulAssign(1.05) })
                If(light.distance.greaterThan(u.lightBorder2), () => { height.mulAssign(dusk) })
                return height
            }
            const col = vec4(u.colors[0]).toVar()
            If(relief(1.0, 1.3).add(dContrast).greaterThanEqual(fbm1), () => {
                col.assign(u.colors[1])
                If(relief(1.5, 1.4).add(dContrast).greaterThanEqual(fbm1), () => {
                    col.assign(u.colors[2])
                    const fbm4 = relief(2.0, 1.8)
                    If(light.distance.lessThan(u.lightBorder1), () => { fbm4.mulAssign(0.9) })
                    If(fbm4.add(dContrast).greaterThanEqual(fbm1), () => { col.assign(u.colors[3]) })
                })
            })

            return vec4(light.shade(col.xyz), alpha.mul(col.w))
        })
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
