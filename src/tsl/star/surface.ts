import { MeshBasicNodeMaterial, Mesh } from 'three/webgpu'
import { Fn, If, clamp, float, floor, uniform, vec4 } from 'three/tsl'
import { starHeat } from '../../shared/star/heat.js'
import type { NF, NV3 } from '../common'
import { paletteAt } from '../ring/common'
import { RIM_CUT, artPixel, artRank, createDisc, surfacePoint } from './shape'
import { RAMP, type StarShared, type SurfaceKnobs } from './uniforms'
import { readSpots, type Spots } from './spots'

/* 0 (darkest) to 1 (white-hot), about 0.5 on average; `at` is a unit direction in the star's frame */
export type Field = (at: NV3, u: StarShared, k: SurfaceKnobs) => NF

export const createSurface = (u: StarShared, k: SurfaceKnobs, first: Field, second: Field | null = null, spots: Spots | null = null) => {
    const blend = uniform(0)
    const { geometry, raw, position } = createDisc(u)
    const fragment = Fn(() => {
        const flat = artPixel(u, raw).toVar()
        const rank = artRank(u, raw).toVar()
        const out = vec4(0.0).toVar()
        const spot = surfacePoint(u)(flat).toVar()
        If(spot.w.greaterThan(RIM_CUT), () => {
            const bare = starHeat({
                direction: spot.xyz, facing: spot.w, knobs: k, blend,
                first: (at) => first(at, u, k), second: second && ((at) => second(at, u, k)),
                spot: spots && readSpots(spot.xyz, u, spots),
            })
            const lit = u.lit?.read(spot.xyz as unknown as NV3, rank, bare)
            const heat = lit ? bare.add(lit.heat) : bare
            const step = clamp(floor(float(1.0).sub(heat).mul(RAMP).add(rank.sub(0.5).mul(k.hatch))), 0.0, RAMP - 1).toVar()
            const plain = paletteAt(u.colors.slice(0, RAMP), step)
            out.assign(lit ? u.lit!.paint(plain, step, lit.tint) : plain)
        })
        return out
    })
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
    material.positionNode = position
    material.fragmentNode = fragment()
    const mesh = new Mesh(geometry, material)
    // The shader places the corners, so three.js can't cull it
    mesh.frustumCulled = false
    return { mesh, blend }
}
