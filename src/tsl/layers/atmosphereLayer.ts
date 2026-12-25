import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import {
    Fn, If, clamp, depth, dot, float, floor, length, max, min, mix, select, smoothstep, sqrt, step, uniform, vec4,
} from 'three/tsl'
import { Color } from '../../palette'
import { ATMOSPHERE_ALPHAS, FUNGAL_AIR, ISLANDS_ATMOSPHERE_COLORS, type AtmosphereSwatches } from '../atmosphereSpec'
import { pixelize, planetUv } from '../common'
import { createLighting } from '../lighting'
import type { LightRig } from '../lightRig'
import type { UF } from '../common'

/* From the JS port; no Godot ancestor */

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
        // Just under 1.04: at 100 pixels some cells sit exactly on it, and rounding would pick a side
        col.assign(mix(col, vec4(0.0), step(1.0399995, dist)))

        const light = createLighting(uv, raw, u.pixels, u.rig, 'seam')
        const lit = float(1.0).toVar()
        If(light.distance.greaterThan(u.lightBorder1), () => { lit.assign(LIT_MID) })
        If(light.distance.greaterThan(u.lightBorder2), () => { lit.assign(LIT_DARK) })

        return vec4(light.shade(col.xyz), col.w.mul(lit))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    // The quad must reach 1.04 + 2/pixels, since pixelize stops short of the edge; 1.2 clears 16 pixels
    return new Mesh(new PlaneGeometry(1.2, 1.2), material)
}

// Steps of alpha from the limb to the top
const BANDS = 7

/* Drawn over the caps and clouds, but at a depth just off the ground, so whatever stands higher stays clear of it */
export const createTallAir = (u: AtmosphereUniforms, range: UF): Mesh => {
    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const at = uv.mul(2.0).sub(1.0).toVar()
        const dist = length(at).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'none')
        // Eased, since a hard border would draw a line across air this deep
        const lit = smoothstep(u.lightBorder1.sub(0.12), u.lightBorder2.add(0.12), light.distance).mul(1 - LIT_DARK).oneMinus()

        const col = vec4(mix(vec4(0.0), vec4(u.colors[0]), smoothstep(0.65, 0.87, dist))).toVar()
        col.assign(mix(col, vec4(u.colors[1]), smoothstep(0.87, 0.99, dist)))
        const thin = clamp(dist.sub(1.0).div(2 * FUNGAL_AIR), 0.0, 1.0).oneMinus().toVar()
        If(dist.greaterThan(1.0), () => {
            // Under 1, or checker dither would fill the whole quad
            const band = clamp(floor(thin.pow(1.6).mul(lit).mul(BANDS).add(min(light.rank, 0.8))), 0.0, BANDS).div(BANDS).toVar()
            col.assign(vec4(mix(vec4(u.colors[2]).xyz, vec4(u.colors[1]).xyz, sqrt(band)), band.mul(0.8)))
        }).Else(() => { col.w.mulAssign(lit) })

        const ground = sqrt(max(dot(at, at).oneMinus(), 0.0)).add(0.01)
        const z = select(dist.lessThan(1.0), ground, float(-1.5))
        depth.assign(range.sub(z.mul(0.5)).div(range.mul(2.0))).toStack()
        return vec4(light.shade(col.xyz), col.w)
    })

    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    material.fragmentNode = fragment()
    // Room for pixelize's floor at 12 pixels
    const side = 1 + 2 * FUNGAL_AIR + 0.16
    return new Mesh(new PlaneGeometry(side, side), material)
}
