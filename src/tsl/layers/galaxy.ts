import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import {
    Fn, distance, float, floor, int, min, mix, pow, step, uniform, uniformArray, vec2, vec4,
} from 'three/tsl'
import { layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv } from '../common'
import { ditherRank } from '../lighting'
import type { DitherModeUniform } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* Galaxy/Galaxy.gdshader; Godot's set_light is a no-op. Statement order follows its fragment. */

export interface GalaxySharedUniforms {
    pixels: UF
    rotation: UF
    seed: UV3
    ditherMode: DitherModeUniform
}

export const createGalaxyUniforms = (v: LayerValues, shared: GalaxySharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    nColors: uniform(v.nColors ?? 6),
    tilt: uniform(v.tilt ?? 4.0),
    nLayers: uniform(v.nLayers ?? 4.0),
    layerHeight: uniform(v.layerHeight ?? 0.4),
    zoom: uniform(v.zoom ?? 2.0),
    swirl: uniform(v.swirl ?? -9.0),
    // Godot's 0.7
    reach: uniform(0.7),
    rim: uniform(10.0),
    colors: uniformArray<'vec4'>(v.colors.map((c) => new Vector4(...c)), 'vec4'),
})
export type GalaxyUniforms = ReturnType<typeof createGalaxyUniforms>

export const createGalaxyLayer = (v: LayerValues, u: GalaxyUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 1), v.noise ?? { hash: 15.5453, tiling: 'none' })
    const size = layerSize(v, 50.0)
    const timeSpeed = float(v.timeSpeed ?? 0.2)
    const rotationOffset = v.rotationOffset ?? 0.0

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const rank = ditherRank(raw, u.pixels, u.ditherMode).toVar()

        uv.mulAssign(u.zoom)
        uv.subAssign(u.zoom.sub(1.0).div(2.0))
        uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
        const uv2 = vec2(uv).toVar()

        uv.assign(vec2(uv.x, uv.y.mul(u.tilt).sub(u.tilt.sub(1.0).div(2.0))))
        const dToCenter = distance(uv, vec2(0.5)).toVar()
        const rot = u.swirl.mul(pow(dToCenter, 0.4))
        const rotatedUv = rotateUv(uv, rot.add(u.time.mul(timeSpeed)))

        const f1 = fbm(rotatedUv.mul(size), u.seed, size).toVar()
        f1.assign(floor(f1.mul(u.nLayers)).div(u.nLayers))

        uv2.assign(vec2(uv2.x, uv2.y.mul(u.tilt).sub(u.tilt.sub(1.0).div(2.0).add(f1.mul(u.layerHeight)))))
        const dToCenter2 = distance(uv2, vec2(0.5)).toVar()
        const rot2 = u.swirl.mul(pow(dToCenter2, 0.4))
        const rotatedUv2 = rotateUv(uv2, rot2.add(u.time.mul(timeSpeed)))
        // Decorrelates the two fbm fields
        const f2 = fbm(rotatedUv2.mul(size).add(vec2(f1).mul(10.0)), u.seed, size).toVar()

        // Alpha reads f2 before the mutations below
        const a = step(f2.add(dToCenter2), u.reach).mul(step(dToCenter2, u.rim)).toVar()

        f2.mulAssign(2.3)
        f2.mulAssign(mix(1.0, 0.94, rank))
        f2.assign(floor(f2.mul(u.nColors)))
        f2.assign(min(f2, u.nColors))
        const col = u.colors.element(int(f2))

        return vec4(col.xyz, a.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return new Mesh(new PlaneGeometry(1, 1), material)
}
