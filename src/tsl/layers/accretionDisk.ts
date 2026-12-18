import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import { Fn, If, clamp, distance, float, mix, pow, select, step, uniform, vec2, vec4 } from 'three/tsl'
import { layerOctaves, layerSize, makeFbm, pixelize, planetUv, posterizeIndex, rotateUv, whereVisible } from '../common'
import { ditherRank } from '../lighting'
import type { DitherModeUniform } from '../lightRig'
import type { NF, UF, UV3 } from '../common'
import type { LayerValues } from '../values'

export interface AccretionDiskSharedUniforms {
    planetPixels: UF
    rotation: UF
    seed: UV3
    ditherMode: DitherModeUniform
}

export const createAccretionDiskUniforms = (v: LayerValues, shared: AccretionDiskSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    timeSpeed: uniform(v.timeSpeed ?? 0.2),
    diskWidth: uniform(v.diskWidth ?? 0.1),
    // Godot's value
    diskCut: uniform(0.15),
    ringPerspective: uniform(v.ringPerspective ?? 4.0),
    nColors: uniform(v.nColors ?? 5),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type AccretionDiskUniforms = ReturnType<typeof createAccretionDiskUniforms>

// Godot passes falling or meeting edges, which smoothstep() leaves undefined in WGSL and GLSL
const anySmoothstep = Fn(([edge0, edge1, x]: [NF, NF, NF]) => {
    const span = float(edge1.sub(edge0)).toVar()
    If(span.abs().lessThan(0.000001), () => {
        span.assign(select(span.greaterThanEqual(0.0), 0.000001, -0.000001))
    })
    const t = clamp(x.sub(edge0).div(span), 0.0, 1.0).toVar()
    return t.mul(t).mul(float(3.0).sub(t.mul(2.0)))
})

export const createAccretionDiskLayer = (v: LayerValues, u: AccretionDiskUniforms): Mesh => {
    const fbm = makeFbm(layerOctaves(v, 3), v.noise ?? { hash: 15.5453, tiling: 'planet' })
    const size = layerSize(v, 50.0)
    const rotationOffset = v.rotationOffset ?? 0.0
    const pixelScale = v.quadScale

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const pixels = u.planetPixels.mul(pixelScale)
        const uv = pixelize(raw, pixels).toVar()
        const rank = ditherRank(raw, pixels, u.ditherMode).toVar()

        uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
        const uv2 = vec2(uv).toVar()

        uv.assign(vec2(uv.x.sub(0.5).mul(1.3).add(0.5), uv.y))
        uv.assign(rotateUv(uv, u.time.mul(u.timeSpeed).mul(2.0).sin().mul(0.01)))

        const lOrigin = vec2(0.5).toVar()
        const dWidth = float(u.diskWidth).toVar()

        If(uv.y.lessThan(0.5), () => {
            uv.assign(vec2(uv.x, uv.y.add(anySmoothstep(distance(vec2(0.5), uv), 0.5, 0.2))))
            dWidth.addAssign(anySmoothstep(distance(vec2(0.5), uv), 0.5, 0.3))
            lOrigin.assign(vec2(lOrigin.x, lOrigin.y.sub(anySmoothstep(distance(vec2(0.5), uv), 0.5, 0.2))))
        }).ElseIf(uv.y.greaterThan(0.53), () => {
            uv.assign(vec2(uv.x, uv.y.sub(anySmoothstep(distance(vec2(0.5), uv), 0.4, 0.17))))
            dWidth.addAssign(anySmoothstep(distance(vec2(0.5), uv), 0.5, 0.2))
            lOrigin.assign(vec2(lOrigin.x, lOrigin.y.add(anySmoothstep(distance(vec2(0.5), uv), 0.5, 0.2))))
        })

        const perspective = vec2(1.0, u.ringPerspective)
        const lightD = distance(uv2.mul(perspective), lOrigin.mul(perspective)).mul(0.3)
        const uvCenter = uv.sub(vec2(0.0, 0.5)).mul(perspective).toVar()
        const centerD = distance(uvCenter, vec2(0.5, 0.0))

        const disk = anySmoothstep(float(0.1).sub(dWidth.mul(2.0)), float(0.5).sub(dWidth), centerD).toVar()
        disk.mulAssign(anySmoothstep(centerD.sub(dWidth), centerD, 0.4))

        return whereVisible(disk, () => {
            uvCenter.assign(rotateUv(uvCenter.add(vec2(0.0, 0.5)), u.time.mul(u.timeSpeed).mul(3.0)))
            disk.mulAssign(pow(fbm(uvCenter.mul(size), u.seed, size), 0.5))

            disk.mulAssign(mix(1.0, 1.2, rank))

            const nPosterized = u.nColors.sub(1.0)
            const paletteIndex = posterizeIndex(disk.add(lightD), nPosterized)
            const col = vec4(u.colors[0]).toVar()
            If(paletteIndex.greaterThanEqual(1.0), () => { col.assign(u.colors[1]) })
            If(paletteIndex.greaterThanEqual(2.0), () => { col.assign(u.colors[2]) })
            If(paletteIndex.greaterThanEqual(3.0), () => { col.assign(u.colors[3]) })
            If(paletteIndex.greaterThanEqual(4.0), () => { col.assign(u.colors[4]) })

            const diskAlpha = step(u.diskCut, disk)
            return vec4(col.xyz, diskAlpha.mul(col.w))
        })
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    const mesh = new Mesh(new PlaneGeometry(1, 1), material)
    mesh.scale.setScalar(v.quadScale)
    return mesh
}
