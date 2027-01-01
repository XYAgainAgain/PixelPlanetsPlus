import { AlwaysDepth, DataTexture, HalfFloatType, LinearFilter, MeshBasicNodeMaterial, RGBAFormat, Vector2, Vector3, Vector4 } from 'three/webgpu'
import { Fn, clamp, depth, floor, mod, positionGeometry, uniform } from 'three/tsl'
import type { NF, UF } from '../common'
import { createBlackHole, type HoleUniforms } from '../../shared/blackHole/blackHole.js'
import type { HoleSpec, LookId, Palette, Pose } from '../../shared/blackHole/kinds.js'
import { setColors, setPhase, setPose } from '../../shared/blackHole/spec.js'
import { COLUMNS, ROWS, lensTable } from '../../shared/blackHole/table.js'
import type { DitherModeUniform } from '../lightRig'
import { rankOf } from '../lighting'
import { beyondDepth } from '../ring/common'
import { HOLE_WIDTH } from './choice'

let table: DataTexture | null = null
export const lens = (): DataTexture => {
    if (table) return table
    table = new DataTexture(lensTable(), COLUMNS, ROWS, RGBAFormat, HalfFloatType)
    table.minFilter = table.magFilter = LinearFilter
    table.needsUpdate = true
    return table
}

export interface HoleParts {
    readonly look: LookId | null
    readonly bend: boolean
    readonly jets: boolean
    readonly only: 'shadow' | 'disk' | 'ring' | 'jets' | null
}
/* half: half the depth that the picture holds, in planet widths. scale: horizon radii in a planet's width. */
export interface HoleDepth { readonly half: UF, readonly scale: UF }
/* cells: across the quad. pixels: across a planet's width. */
export interface HoleFrame {
    readonly spec: HoleSpec
    readonly pose: Pose
    readonly spin: number
    readonly phase: number
    readonly cells: number
    readonly pixels: number
}
const PLAIN = ['orbit', 'inner', 'brightness', 'contrast', 'falloff', 'beaming', 'ring', 'glow', 'arms', 'pitch', 'jetLight', 'shear', 'twist', 'tint', 'knots'] as const satisfies readonly (keyof HoleSpec & keyof HoleUniforms)[]

export const createHoleSkin = (parts: HoleParts, ditherMode: DitherModeUniform, sorted: HoleDepth | null = null) => {
    const place = sorted && ((near: NF, beyond: NF): void => { depth.assign(clamp(sorted.half.sub(beyondDepth(sorted.half, beyond, near.div(sorted.scale))).div(sorted.half.mul(2.0)), 0.0, 1.0)).toStack() })
    const { uniforms: u, color } = createBlackHole({ ...parts, ...(place && { place }) }, parts.bend ? lens() : null, { Vector2, Vector3, Vector4 })
    const across = uniform(100)
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true })
    if (sorted) Object.assign(material, { depthTest: true, depthWrite: true, depthFunc: AlwaysDepth })
    material.fragmentNode = Fn(() => {
        // Nudged off the cells' edges
        const cell = floor(positionGeometry.xy.mul(across).add(0.002)).toVar()
        return color(cell, rankOf(mod(cell, 8.0).toVar(), ditherMode))
    })()
    let painted = ''
    return {
        material,
        write: ({ spec, pose, spin, phase, cells, pixels }: HoleFrame, palette: Omit<Palette, 'name'>): void => {
            across.value = cells
            u.texel.value = HOLE_WIDTH / spec.size / pixels
            u.seed.value = spec.seed
            u.spin.value = spin
            u.reach.value = Math.log(spec.outer / spec.inner)
            for (const key of PLAIN) u[key].value = spec[key]
            u.heat.value.set(...spec.heat)
            u.jet.value.set(spec.jetLength, ...spec.jetShape)
            setPose(u, pose)
            setPhase(u, spec, phase)
            const paint = JSON.stringify(palette)
            if (paint === painted) return
            painted = paint
            setColors(u, { name: '', ...palette })
        },
    }
}
export type HoleSkin = ReturnType<typeof createHoleSkin>
