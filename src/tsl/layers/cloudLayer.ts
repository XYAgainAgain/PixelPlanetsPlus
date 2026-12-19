import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import {
    Fn, If, Loop, distance, float, select, smoothstep, step, uniform, vec2, vec4,
} from 'three/tsl'
import {
    circleCutout, layerOctaves, layerSize, makeCircleNoise, makeFbm, pixelize, planetUv, rotateUv, spherify, tipGuard, tipSphere, wrapScroll,
} from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF, UV3 } from '../common'
import type { LayerValues } from '../values'

/* LandMasses/Clouds.gdshader; statement order follows Godot's fragment */

export interface CloudSharedUniforms {
    pixels: UF
    rotation: UF
    rig: LightRig
    seed: UV3
}

export const createCloudUniforms = (v: LayerValues, shared: CloudSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    cloudCover: uniform(v.cloudCover ?? 0.415),
    stretch: uniform(v.stretch ?? 2.0),
    cloudCurve: uniform(v.cloudCurve ?? 1.3),
    lightBorder1: uniform(v.lightBorder1 ?? 0.52),
    lightBorder2: uniform(v.lightBorder2 ?? 0.62),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type CloudUniforms = ReturnType<typeof createCloudUniforms>

export const createCloudLayer = (v: LayerValues, u: CloudUniforms): Mesh => {
    const spec = v.noise ?? { hash: 15.5453, tiling: 'simple' as const }
    const fbm = makeFbm(layerOctaves(v, 2), spec)
    const circleNoise = makeCircleNoise(spec)
    const size = layerSize(v, 7.745)
    const timeSpeed = float(v.timeSpeed ?? 0.47)

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'plain')
        const alpha = circleCutout(uv).toVar()
        const dToCenter = distance(uv, vec2(0.5)).toVar()

        if (v.tip) uv.assign(tipSphere(uv, u.rotation, v.tip))
        else {
            uv.assign(rotateUv(uv, u.rotation))
            uv.assign(spherify(uv))
        }
        uv.assign(vec2(uv.x, uv.y.add(smoothstep(0.0, u.cloudCurve, uv.x.sub(0.4).abs()))))

        const cuv = uv.mul(vec2(1.0, u.stretch))
        const scroll = vec2(v.tip ? wrapScroll(u.time.mul(timeSpeed), size) : u.time.mul(timeSpeed), 0.0)
        const guard = v.tip ? tipGuard(size).toVar() : null
        const cNoise = float(0.0).toVar()
        Loop(9, ({ i }) => {
            const at = cuv.mul(size).mul(0.3).add(float(i).add(11.0)).add(scroll)
            cNoise.addAssign(circleNoise(guard ? at.add(vec2(guard.x, 0.0)) : at, u.seed, size))
        })
        const cloudAt = cuv.mul(size).add(cNoise).add(scroll)
        const c = fbm(guard ? cloudAt.add(guard) : cloudAt, u.seed, size).toVar()

        const d = light.distance.add(c.mul(0.2)).toVar()
        const col = vec4(u.colors[0]).toVar()
        If(c.lessThan(u.cloudCover.add(0.03)), () => { col.assign(u.colors[1]) })
        If(d.greaterThan(u.lightBorder1), () => { col.assign(u.colors[2]) })
        If(d.greaterThan(u.lightBorder2), () => { col.assign(u.colors[3]) })

        // Godot's flat 0.5, not the disc's 0.49999
        c.mulAssign(step(dToCenter, 0.5))
        const shown = step(u.cloudCover, c).mul(alpha).mul(col.w)
        if (v.veil === undefined) return vec4(light.shade(col.xyz), shown)
        // Dither off: the veil becomes plain transparency
        const veiled = select(u.rig.ditherMode.lessThan(0.5), float(v.veil), step(light.rank, v.veil))
        return vec4(light.shade(col.xyz), shown.mul(veiled))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
