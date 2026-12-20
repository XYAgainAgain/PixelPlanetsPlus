import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import {
    Fn, If, float, length, mix, smoothstep, step, uniform, vec4,
} from 'three/tsl'
import { Color } from '../../palette'
import { ATMOSPHERE_ALPHAS, ISLANDS_ATMOSPHERE_COLORS, type AtmosphereSwatches } from '../atmosphereSpec'
import { pixelize, planetUv } from '../common'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF } from '../common'

/* Optional rim from the JS port; no Godot ancestor */

// Rim alpha past each light border
const LIT_MID = 0.55
const LIT_DARK = 0.15

export interface AtmosphereSharedUniforms {
    pixels: UF
    rig: LightRig
}

export const createAtmosphereUniforms = (
    shared: AtmosphereSharedUniforms,
    borders: readonly [number, number] = [0.4, 0.6],
    swatches: AtmosphereSwatches = ISLANDS_ATMOSPHERE_COLORS,
) => ({
    ...shared,
    lightBorder1: uniform(borders[0]),
    lightBorder2: uniform(borders[1]),
    colors: swatches.map((hex, index) => {
        const { r, g, b } = Color.fromHex(hex)
        return uniform(new Vector4(r, g, b, ATMOSPHERE_ALPHAS[index]!))
    }),
})
export type AtmosphereUniforms = ReturnType<typeof createAtmosphereUniforms>

export const createAtmosphereLayer = (u: AtmosphereUniforms): Mesh => {
    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const dist = length(uv.mul(2.0).sub(1.0)).toVar()

        const col = vec4(mix(vec4(0.0), vec4(u.colors[0]), smoothstep(0.65, 0.87, dist))).toVar()
        col.assign(mix(col, vec4(u.colors[1]), smoothstep(0.87, 0.97, dist)))
        col.assign(mix(col, vec4(u.colors[2]), smoothstep(0.97, 1.04, dist)))
        // smoothstep(1.04, 1.04, d) is degenerate and may NaN in WGSL
        col.assign(mix(col, vec4(0.0), step(1.04, dist)))

        const light = createLighting(uv, raw, u.pixels, u.rig, 'seam')
        const lit = float(1.0).toVar()
        If(light.distance.greaterThan(u.lightBorder1), () => { lit.assign(LIT_MID) })
        If(light.distance.greaterThan(u.lightBorder2), () => { lit.assign(LIT_DARK) })

        return vec4(light.shade(col.xyz), col.w.mul(lit))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    // The quad needs at least 1.04 + 2/pixels (pixelize stops short of the edge); 1.2 clears 16–4096
    return new Mesh(new PlaneGeometry(1.2, 1.2), material)
}
