import { Vector4, type Mesh } from 'three/webgpu'
import { If, dot, float, floor, fract, max, min, select, uint, uniform, vec2, vec4 } from 'three/tsl'
import type { LayerValues } from '../values'
import { BONE_DRY, brineHeight, createPlayaMesh, hashCell, type PlayaUniforms } from './playaField'

// Quad units from the light
const GLINT_REACH = 0.23

export const createBrinePoolsUniforms = (v: LayerValues, shared: PlayaUniforms) => ({
    ...shared,
    // Salt rim, then shallow/middle/deep for each brine, then night
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type BrinePoolsUniforms = ReturnType<typeof createBrinePoolsUniforms>

export const createBrinePoolsLayer = (v: LayerValues, u: BrinePoolsUniforms): Mesh => createPlayaMesh(v, u, (playa) => {
    const { light, at, period, cellPixels } = playa
    const { height, run, chemistry, shaded, dark } = playa.readRelief()
    const level = brineHeight(u).toVar()
    const depth = level.sub(height).toVar()
    const col = vec4(0.0).toVar()
    // Near the limb the rim clears any basin, so Cover 0 needs this guard
    const wet = u.dryness.lessThan(BONE_DRY - 0.001).toVar()
    If(wet.and(depth.greaterThanEqual(0.0)), () => {
        If(dark, () => { col.assign(u.colors[7]) }).Else(() => {
            const dither = light.rank.sub(0.5).mul(0.03).toVar()
            const second = chemistry.add(dither).greaterThan(0.0)
            const brine = (band: number) => select(second, vec4(u.colors[band + 3]), vec4(u.colors[band]))
            const band = max(level.add(0.1), 0.0).mul(6.0).add(1.0).toVar()
            const sunk = depth.add(dither).add(select(shaded, float(0.05), float(0.0))).div(band).toVar()
            col.assign(brine(1))
            If(sunk.greaterThan(0.035), () => { col.assign(brine(2)) })
            If(sunk.greaterThan(0.09), () => { col.assign(brine(3)) })
            If(light.distance.lessThan(GLINT_REACH), () => {
                const perCell = min(cellPixels.mul(0.8), 90.0).toVar()
                const glints = max(floor(perCell.mul(vec2(0.5, 1.0))), 1.0).toVar()
                const glint = at.mul(glints).toVar()
                const sparkle = hashCell(floor(glint), period.mul(glints), u.hashSeed.add(uint(104))).x
                const middle = fract(glint).sub(0.5)
                const within = dot(middle, middle).lessThan(max(perCell.div(cellPixels).mul(0.4), 0.2))
                If(within.and(sparkle.greaterThan(light.distance.mul(0.3).add(0.94))), () => { col.assign(u.colors[0]) })
            })
        })
    }).ElseIf(wet.and(depth.greaterThan(max(run, 0.006).negate())).and(shaded.not()), () => { col.assign(u.colors[0]) })
    return vec4(light.shade(col.xyz), col.w)
})
