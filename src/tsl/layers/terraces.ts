import { Vector4, type Mesh } from 'three/webgpu'
import { If, clamp, dot, float, floor, length, max, min, mix, mod, select, step, uint, uniform, vec2, vec4 } from 'three/tsl'
import type { NF, NV2 } from '../common'
import type { LayerValues } from '../values'
import { RING_WIDTH, createPlayaMesh, plainNoises, type PlayaUniforms } from './playaField'

export const createTerracesUniforms = (v: LayerValues, shared: PlayaUniforms) => ({
    ...shared,
    // Lit edge, two strata, cliff, and night, then the old shorelines of each brine, then one for them in the shade
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type TerracesUniforms = ReturnType<typeof createTerracesUniforms>

// Shorelines below the seed's waterline
const LOWEST_RING = -3

const unit = (v: NV2): NV2 => v.div(max(length(v), 0.00001))

export const createTerracesLayer = (v: LayerValues, u: TerracesUniforms): Mesh => createPlayaMesh(v, u, (playa) => {
    const { light, uv } = playa
    const { height, chemistry, shaded, dark, slope, run } = playa.readRelief()
    const facing = dot(unit(slope), unit(u.rig.relief.xy.sub(uv))).negate().toVar()
    const edge = u.stepHeight.mul(0.07)
    // Elevation an edge covers: 1 art pixel, or more at small pixel counts, narrowing side-on to the light
    const taper = (turn: NF, from: number): NF => max(run.mul(step(from, turn)), edge.mul(clamp(turn.sub(from).mul(2.2), 0.0, 1.0)))
    const lit = taper(facing, 0.15).toVar()
    const cliff = taper(facing.negate(), 0.1).toVar()

    const alpha = float(0.0).toVar()
    const col = vec4(u.colors[1]).toVar()
    const above = height.sub(u.coast).toVar()
    If(above.greaterThanEqual(0.0), () => {
        alpha.assign(1.0)
        If(dark, () => { col.assign(u.colors[4]) }).Else(() => {
            const level = floor(above.div(u.stepHeight)).toVar()
            const up = above.sub(level.mul(u.stepHeight)).toVar()
            const lower = mod(level, 2.0).greaterThan(0.5)
            If(lower, () => { col.assign(u.colors[2]) })
            If(shaded, () => { col.assign(u.colors[3]) })
            If(u.wind.greaterThan(0.0), () => {
                // Ridges lie along the wind, at least 5 art pixels apart.
                const stretch = vec2(2.0, clamp(floor(playa.cellPixels.div(5.0)), 2.0, 9.0)).toVar()
                const ridge = plainNoises(playa.at.mul(stretch), playa.period.mul(stretch), u.hashSeed.add(uint(103))).x
                If(ridge.add(light.rank.sub(0.5).mul(0.06)).greaterThan(mix(0.8, 0.6, u.wind)), () => {
                    col.assign(select(shaded, vec4(u.colors[4]), select(lower, vec4(u.colors[3]), vec4(u.colors[2]))))
                })
            })
            If(up.lessThan(lit), () => { col.assign(select(shaded, vec4(u.colors[2]), vec4(u.colors[0]))) })
            If(up.lessThan(cliff).or(u.stepHeight.sub(up).lessThan(cliff)), () => { col.assign(u.colors[3]) })
        })
    }).ElseIf(dark.not(), () => {
        const old = height.sub(u.waterline).toVar()
        const ring = floor(old.div(u.ringHeight)).toVar()
        const off = old.sub(ring.mul(u.ringHeight))
        const width = min(max(run.mul(1.2), u.ringHeight.mul(RING_WIDTH)), u.ringHeight.mul(0.45))
        alpha.assign(step(off, width).mul(step(LOWEST_RING, ring)).mul(step(ring, u.ringCount.sub(0.5))).mul(step(run.mul(2.5), u.ringHeight)))
        col.assign(select(chemistry.greaterThan(0.0), vec4(u.colors[6]), vec4(u.colors[5])))
        If(shaded, () => { col.assign(u.colors[7]) })
        If(above.negate().lessThan(cliff), () => {
            alpha.assign(1.0)
            col.assign(u.colors[3])
        })
    })
    return vec4(light.shade(col.xyz), alpha.mul(col.w))
})
