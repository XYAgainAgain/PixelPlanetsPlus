import { Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import { Fn, If, clamp, float, floor, int, max, select, vec4 } from 'three/tsl'
import { seenPoint } from '../../shared/deadStar/bending.js'
import { dwarfHeat, neutronHeat } from '../../shared/deadStar/heat.js'
import { RIM_CUT, artPixel, artRank, createDisc, toLevel, toStar } from '../star/shape'
import type { NV4 } from '../common'
import type { Crust, Crystal, Neutron, Ripples } from './looks/contract'
import { RAMP } from './palettes'
import { createTables } from './tables'
import type { DeadShared, HostKnobs, LookKnobs } from './uniforms'

export type SurfaceLook =
    | { readonly kind: 'whiteDwarf', readonly ripples: Ripples, readonly crystal: Crystal }
    | { readonly kind: 'neutronStar', readonly neutron: Neutron }
    | { readonly kind: 'magnetar', readonly crust: Crust }

export const createSurface = (u: DeadShared, k: LookKnobs, h: HostKnobs, look: SurfaceLook): Mesh => {
    const { table, refresh } = createTables()
    const white = look.kind === 'whiteDwarf' ? { ripples: look.ripples(u, k, table), crystal: look.crystal(u, k, table) } : null
    const hot = look.kind === 'neutronStar' ? look.neutron(u, k, table) : look.kind === 'magnetar' ? look.crust(u, k, table) : null
    const { geometry, raw, position } = createDisc(u)
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
    material.positionNode = position
    material.fragmentNode = Fn(() => {
        const out = vec4(0.0).toVar()
        // Mirrored by pointOnDead in pose.ts
        const { at, facing } = seenPoint(toLevel(u, artPixel(u, raw)).toVar(), h.bend)
        // Turned before it is stored: Metal rounds the other order differently
        const seen = vec4(toStar(u, at), facing).toVar()
        If(seen.w.greaterThan(RIM_CUT), () => {
            const rank = artRank(u, raw).toVar()
            const star = { direction: seen.xyz.toVar(), facing: seen.w, samples: u.pixels }
            const dwarf = white ? dwarfHeat({ ...star, seed: u.salt, knobs: { ...h, grown: k.grown }, ...white, quakes: u }) : null
            const { heat: bare, dark, line } = dwarf ?? neutronHeat({ ...star, knobs: h, look: hot!, quakes: look.kind === 'neutronStar' ? u : null })
            const [soot, face] = [dwarf?.soot ?? float(0.0), dwarf?.face ?? float(0.0)]
            const lit = u.lit?.read(star.direction, rank, bare)
            const heat = lit ? bare.add(lit.heat) : bare
            const cut = rank.sub(0.5).mul(h.hatch).toVar()
            const step = clamp(floor(float(1.0).sub(heat).mul(RAMP).add(dark.mul(2.0)).add(cut)), 0.0, RAMP - 1).add(face.mul(RAMP)).toVar()
            const grime = soot.add(cut.mul(0.8)).toVar()
            if (white) If(grime.greaterThan(0.5), () => { step.assign(select(grime.greaterThan(1.1), float(2 * RAMP), max(step, face.mul(RAMP).add(RAMP - 2)))) })
            // Dither breaks a white dwarf's pixel-wide facet edges into dashes
            const glow = floor(line.mul(2.0).add(0.5).add(white ? select(line.lessThan(0.5), float(0.0), cut) : cut)).toVar()
            If(glow.greaterThanEqual(1.0).and(grime.lessThanEqual(0.5)), () => { step.assign(select(glow.greaterThanEqual(2.0), float(0.0), float(2 * RAMP + 1))) })
            const plain = h.tones.element(int(step))
            out.assign(lit ? u.lit!.paint(plain as unknown as NV4, step, lit.tint) : plain)
        })
        return out
    })()
    const mesh = new Mesh(geometry, material)
    // The shader places the corners, so three.js can't cull it
    mesh.frustumCulled = false
    mesh.onBeforeRender = refresh
    return mesh
}
