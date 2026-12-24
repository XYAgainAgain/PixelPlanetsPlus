import { Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import { Fn, If, clamp, dot, float, floor, int, max, min, mix, select, smoothstep, sqrt, vec3, vec4 } from 'three/tsl'
import type { NF, NV2, NV3, NV4 } from '../common'
import { RIM_CUT, artPixel, artRank, createDisc, toLevel, toStar } from '../star/shape'
import type { Crust, Crystal, Neutron, Ripples } from './looks/contract'
import { patchAt, ringAt, salted, swing } from './looks/parts'
import { RAMP } from './palettes'
import { createTables } from './tables'
import type { DeadShared, HostKnobs, LookKnobs } from './uniforms'

const FLOOR = 0.36
// The second face's middle, near the equator so a turn shows both
const SECOND = [0.963, 0.27, 0] as const

/* xyz: direction in the star's frame. w: 1 mid-disc, 0 at the rim, negative outside. Mirrored by pointOnDead in pose.ts. */
const seenPoint = (u: DeadShared, bend: NF, flat: NV2): NV4 => {
    const level = toLevel(u, flat).toVar()
    const inside = float(1.0).sub(dot(level, level)).toVar()
    const facing = sqrt(max(inside, 0.0)).toVar()
    // Beloborodov 2002: 1 − cos ψ = (1 − cos α) / (1 − rs/R)
    const down = float(1.0).sub(float(1.0).sub(facing).mul(bend)).toVar()
    // sin ψ over the radius, with the radius divided out so the middle is safe
    const wide = sqrt(max(bend.mul(down.add(1.0)).div(facing.add(1.0)), 0.0))
    return vec4(toStar(u, vec3(level.mul(wide), down)), facing.sub(max(inside.negate(), 0.0)))
}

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
        const seen = seenPoint(u, h.bend, artPixel(u, raw)).toVar()
        If(seen.w.greaterThan(RIM_CUT), () => {
            const rank = artRank(u, raw).toVar()
            const at = seen.xyz.toVar() as NV3
            const heat = float(0.5).toVar()
            const line = float(0.0).toVar()
            const dark = float(0.0).toVar()
            const scar = float(0.0).toVar()
            const lift = float(0.0).toVar()
            const face = float(0.0).toVar()
            if (white) {
                If(h.ripples.greaterThan(0.0).and(k.grown.lessThan(1.0)), () => {
                    const ink = white.ripples(at)
                    heat.assign(ink.heat.sub(0.5).mul(h.ripples).add(0.5))
                    if (ink.line) line.assign(ink.line)
                    if (ink.dark) dark.assign(ink.dark)
                })
                If(k.grown.greaterThan(0.0), () => {
                    const ink = white.crystal(at)
                    const solid = ink.solid.toVar()
                    heat.assign(mix(heat, ink.heat, solid))
                    line.assign(mix(line, ink.line ?? float(0.0), solid))
                    dark.assign(mix(dark, ink.dark ?? float(0.0), solid))
                })
                If(h.twoFaced.greaterThan(0.0), () => {
                    const side = dot(at, vec3(...SECOND)).toVar()
                    // Past both ends, so 0 and 1 leave one face
                    const edge = float(1.0).sub(h.twoFaced.mul(2.0)).mul(1.35).toVar()
                    If(side.greaterThan(edge.sub(0.34)), () => {
                        const ragged = swing(at.mul(3.1), salted(u, 180)).mul(0.24).add(swing(at.mul(8.3), salted(u, 181)).mul(0.1))
                        face.assign(select(side.add(ragged).greaterThan(edge), 1.0, 0.0))
                    })
                })
                If(h.scars.greaterThan(0.0), () => {
                    const torn = swing(at.mul(7.0), salted(u, 183)).toVar()
                    const smear = swing(vec3(at.x.mul(1.5), at.y.mul(4.6).add(torn.mul(0.35)), at.z.mul(1.5)), salted(u, 182))
                    scar.assign(smear.add(torn.mul(0.22)).sub(float(0.62).sub(h.scars.mul(1.15))).mul(3.4))
                })
                lift.assign(ringAt(at, u).mul(0.75))
            } else {
                const ink = hot!(at)
                heat.assign(ink.heat)
                if (ink.line) line.assign(ink.line)
                if (ink.dark) dark.assign(ink.dark)
                if (look.kind === 'neutronStar') lift.assign(patchAt(at, u).mul(0.7))
            }
            heat.assign(heat.sub(0.5).mul(h.contrast.mul(1.6)).add(0.66).add(h.warmth).add(lift))
            heat.assign(max(heat.sub(float(1.0).sub(seen.w).mul(h.limb).mul(0.8)), min(heat, FLOOR)))
            const thin = max(float(0.05), float(1.7).div(u.pixels)).toVar()
            const rim = smoothstep(thin, thin.mul(2.2), float(1.0).sub(sqrt(max(float(1.0).sub(seen.w.mul(seen.w)), 0.0)))).oneMinus()
            heat.addAssign(rim.mul(h.bend.sub(1.0)).mul(1.1))
            const cut = rank.sub(0.5).mul(h.hatch).toVar()
            const step = clamp(floor(float(1.0).sub(heat).mul(RAMP).add(dark.mul(2.0)).add(cut)), 0.0, RAMP - 1).add(face.mul(RAMP)).toVar()
            const soot = scar.add(cut.mul(0.8)).toVar()
            if (white) If(soot.greaterThan(0.5), () => { step.assign(select(soot.greaterThan(1.1), float(2 * RAMP), max(step, face.mul(RAMP).add(RAMP - 2)))) })
            // Dither breaks a white dwarf's pixel-wide facet edges into dashes
            const glow = floor(line.mul(2.0).add(0.5).add(white ? select(line.lessThan(0.5), float(0.0), cut) : cut)).toVar()
            If(glow.greaterThanEqual(1.0).and(soot.lessThanEqual(0.5)), () => { step.assign(select(glow.greaterThanEqual(2.0), float(0.0), float(2 * RAMP + 1))) })
            out.assign(h.tones.element(int(step)))
        })
        return out
    })()
    const mesh = new Mesh(geometry, material)
    // The shader places the corners, so three.js can't cull it
    mesh.frustumCulled = false
    mesh.onBeforeRender = refresh
    return mesh
}
