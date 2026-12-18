import { Vector4, type Mesh } from 'three/webgpu'
import { If, select, uniform, vec4 } from 'three/tsl'
import type { LayerValues } from '../values'
import { createPlayaMesh, highWater, type PlayaUniforms } from './playaField'

export const createSaltFlatsUniforms = (v: LayerValues, shared: PlayaUniforms) => ({
    ...shared,
    // Three shades of dry salt, then damp salt in the light and in the shade for each brine
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type SaltFlatsUniforms = ReturnType<typeof createSaltFlatsUniforms>

export const createSaltFlatsLayer = (v: LayerValues, u: SaltFlatsUniforms): Mesh => createPlayaMesh(v, u, ({ light, readHeight }) => {
    const { height, chemistry, shaded, dark } = readHeight()
    const dither = light.rank.sub(0.5).mul(0.02).toVar()
    const damp = height.add(dither).lessThan(highWater(u))
    const second = chemistry.add(dither).greaterThan(0.0)

    const col = vec4(u.colors[0]).toVar()
    If(shaded, () => { col.assign(u.colors[1]) })
    If(dark, () => { col.assign(u.colors[2]) }).ElseIf(damp, () => {
        col.assign(select(second, vec4(u.colors[5]), vec4(u.colors[3])))
        If(shaded, () => { col.assign(select(second, vec4(u.colors[6]), vec4(u.colors[4]))) })
    })
    return vec4(light.shade(col.xyz), col.w)
})
