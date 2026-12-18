import { Vector4, type Mesh } from 'three/webgpu'
import { If, clamp, float, floor, max, step, uint, uniform, vec4 } from 'three/tsl'
import type { NF } from '../common'
import type { LayerValues } from '../values'
import { brineHeight, createPlayaMesh, highWater, readPolygons, type PlayaUniforms } from './playaField'

// Art px; smaller polygons turn to noise
const SMALLEST_POLYGON = 12
const SMALLEST_FINE_POLYGON = 18

export const createSaltCracksUniforms = (v: LayerValues, shared: PlayaUniforms) => ({
    ...shared,
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type SaltCracksUniforms = ReturnType<typeof createSaltCracksUniforms>

export const createSaltCracksLayer = (v: LayerValues, u: SaltCracksUniforms): Mesh => createPlayaMesh(v, u, (playa) => {
    const { light, cellPixels } = playa
    const { height, shaded, dark } = playa.readHeight()
    const line = float(0.0).toVar()
    const draw = (cells: NF, salt: number, width: number, kept: number): void => {
        const { distance, run, shared } = readPolygons(playa, cells, u.hashSeed.add(uint(salt)))
        // Near the limb the polygons get too narrow to outline.
        line.assign(max(line, step(distance, max(run.mul(0.5), width)).mul(step(run, 0.14)).mul(step(shared, kept))))
    }
    // Cracks stop where terraces, shorelines, and pools cover them, unless those layers are hidden
    const dry = height.greaterThan(highWater(u)).and(height.lessThan(u.coast)).or(u.terracesShown.lessThan(0.5).and(height.greaterThanEqual(brineHeight(u))))
    const drained = u.brineShown.lessThan(0.5).and(height.lessThan(brineHeight(u)))
    If(dry.or(drained).and(dark.not()), () => {
        const count = clamp(floor(cellPixels.div(SMALLEST_POLYGON)), 1.0, u.polygons).toVar()
        draw(count, 101, 0.016, 0.92)
        const fine = count.mul(4.0)
        If(cellPixels.div(fine).greaterThan(SMALLEST_FINE_POLYGON), () => { draw(fine, 102, 0.008, 0.9) })
    })

    const col = vec4(u.colors[0]).toVar()
    If(shaded, () => { col.assign(u.colors[1]) })
    return vec4(light.shade(col.xyz), line.mul(col.w))
})
