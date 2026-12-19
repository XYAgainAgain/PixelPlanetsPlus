import { MeshBasicNodeMaterial, Vector2, Vector4, type Mesh } from 'three/webgpu'
import { Fn, If, Loop, float, floor, pow, select, smoothstep, uniform, vec2, vec4 } from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeCircleNoise, makeFbm, pixelize, planetUv, rotateUv, roundedSize, spherify, tipGuard, tipSphere, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

export interface GasLayersSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createGasLayersUniforms = (v: LayerValues, shared: GasLayersSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    cloudCover: uniform(v.cloudCover ?? 0.61),
    stretch: uniform(v.stretch ?? 2.204),
    cloudCurve: uniform(v.cloudCurve ?? 1.376),
    bands: uniform(v.bands ?? 0.892),
    stormCut: uniform(0.625),
    stormScales: uniform(new Vector2(1, 1)),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
    darkColors: (v.darkColors ?? v.colors).map((c) => uniform(new Vector4(...c))),
})
/* Scales for each side of a moved cut; [1, 1] at Godot's 0.625 */
export const stormScales = (cut: number): [number, number] => [0.625 / cut, 0.375 / Math.max(1 - cut, 0.01)]

export type GasLayersUniforms = ReturnType<typeof createGasLayersUniforms>

export const createGasLayersLayer = (v: LayerValues, u: GasLayersUniforms): Mesh => {
    const spec = v.noise ?? { hash: 15.5453, tiling: 'planet' as const }
    const fbm = makeFbm(layerOctaves(v, 3), spec)
    const circleNoise = makeCircleNoise(spec)
    const size = layerSize(v, 10.107)
    const timeSpeed = float(v.timeSpeed ?? 0.05)
    const rotationOffset = v.rotationOffset ?? 0.0

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'soft')
        const alpha = circleCutout(uv).toVar()

        if (v.tip) uv.assign(tipSphere(uv, u.rotation, v.tip, rotationOffset))
        else {
            uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
            uv.assign(spherify(uv))
        }

        const guard = v.tip ? tipGuard(size).toVar() : null
        const bandY = uv.y.mul(size).mul(u.bands)
        const band = fbm(vec2(0.0, guard ? bandY.add(guard.y) : bandY), u.seed, size)
        const scroll = vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0).toVar()
        const turb = float(0.0).toVar()
        Loop(10, ({ i }) => {
            const at = uv.mul(size).mul(0.3).add(float(i).add(11.0)).add(scroll)
            turb.addAssign(circleNoise(guard ? at.add(vec2(guard.x, 0.0)) : at, u.seed, size))
        })

        // Scrolls, unlike Godot's; one period more keeps it above 0, since below it GPU mod() can miss the wrap
        const at1 = uv.mul(size).add(vec2(roundedSize(size).mul(2.0), 0.0)).sub(scroll)
        const fbm1 = fbm(guard ? at1.add(guard) : at1, u.seed, size)
        const at2 = uv.mul(vec2(1.0, 2.0)).mul(size).add(fbm1).sub(scroll).add(turb)
        const fbm2 = fbm(guard ? at2.add(guard) : at2, u.seed, size).toVar()
        fbm2.mulAssign(pow(band, 2.0).mul(7.0))
        const ramp = fbm2.add(light.distance.mul(1.8)).toVar()
        fbm2.addAssign(light.distance.sub(0.3))
        // Keeps the upper edge above the lower with every light off
        fbm2.assign(smoothstep(-0.2, float(4.0).sub(fbm2).max(-0.1999), ramp))
        fbm2.mulAssign(float(1.0).sub(light.rank).mul(u.rig.seamShare).mul(0.1).add(1.0))

        const calm = fbm2.lessThan(u.stormCut)
        // At scale 1, x - 0.625 + 0.625 rounds back to x
        const banded = select(calm, fbm2.mul(u.stormScales.x), fbm2.sub(u.stormCut).mul(u.stormScales.y).add(0.625))
        const posterized = floor(banded.mul(4.0)).div(2.0)
        const col = vec4(0.0, 0.0, 0.0, 1.0).toVar()
        If(calm, () => {
            col.assign(u.colors[0])
            If(posterized.greaterThanEqual(0.5), () => { col.assign(u.colors[1]) })
            If(posterized.greaterThanEqual(1.0), () => { col.assign(u.colors[2]) })
        }).Else(() => {
            const darkIndex = posterized.sub(1.0).mul(2.0)
            col.assign(u.darkColors[0])
            If(darkIndex.greaterThanEqual(1.0), () => { col.assign(u.darkColors[1]) })
            If(darkIndex.greaterThanEqual(2.0), () => { col.assign(u.darkColors[2]) })
        })

        return vec4(light.shade(col.xyz), alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
