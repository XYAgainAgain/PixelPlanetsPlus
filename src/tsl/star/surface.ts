import { MeshBasicNodeMaterial, Mesh } from 'three/webgpu'
import { Fn, If, clamp, float, floor, max, min, mix, sqrt, uniform, vec4 } from 'three/tsl'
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
            const marks = spots ? readSpots(spot.xyz, u, spots) : null
            const heat = float(0.0).toVar()
            const read = (at: NV3): void => {
                if (second) {
                    If(blend.lessThan(1.0), () => { heat.assign(first(at, u, k)) })
                    If(blend.greaterThan(0.0), () => { heat.assign(mix(heat, second(at, u, k), blend)) })
                } else heat.assign(first(at, u, k))
                heat.assign(heat.sub(0.5).mul(k.contrast.mul(1.6)).add(0.62).add(k.warmth))
                heat.addAssign(spot.y.mul(spot.y).mul(0.62).sub(0.22).mul(k.poles))
                heat.assign(max(heat.sub(float(1.0).sub(sqrt(spot.w)).mul(k.limb).mul(0.62)), min(heat, k.limbFloor)))
            }
            if (marks) {
                const at = marks.at.toVar()
                heat.assign(marks.heat)
                If(marks.clear, () => { read(at); heat.addAssign(marks.glow) })
            } else read(spot.xyz)
            const step = clamp(floor(float(1.0).sub(heat).mul(RAMP).add(rank.sub(0.5).mul(k.hatch))), 0.0, RAMP - 1).toVar()
            out.assign(paletteAt(u.colors.slice(0, RAMP), step))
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
