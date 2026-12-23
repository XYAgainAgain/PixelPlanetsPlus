import { Break, If, Loop, abs, clamp, cos, cross, dot, float, floor, fract, max, min, sin, smoothstep, step, uint, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, drift, hashCell, salted, swing } from '../noise'
import type { Field } from '../surface'
import type { StarShared, SurfaceKnobs } from '../uniforms'

const grain = (at: NV3, motion: NV3, u: StarShared, k: SurfaceKnobs, frequency: NF = k.cells): NF => {
    const p = askew(at).toVar()
    const step = motion.mul(0.31).toVar()
    const size = u.pixels.div(frequency.mul(2.0)).toVar()
    const weight = float(1.0).toVar()
    const sum = float(0.0).toVar()
    Loop(k.octaves, ({ i }) => {
        const n = swing(p.add(step), salted(u, 110).add(uint(i)))
        sum.addAssign(n.mul(weight).mul(smoothstep(0.45, 2.0, size)))
        p.assign(askew(p).mul(2.07).add(3.1))
        step.assign(vec3(step.y, step.x, step.z.negate()))
        weight.mulAssign(0.49)
        size.divAssign(2.07)
    })
    return sum
}

const patches = (at: NV3, motion: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const scale = k.cells.mul(0.19).add(0.73)
    return swing(askew(at).mul(scale).sub(motion.mul(0.21)), salted(u, 120)).mul(k.patches)
}

export const curls: Field = (at, u, k) => {
    const t = drift(u, 1, 1.0).toVar()
    const dense = smoothstep(2.5, 4.5, k.cells).toVar()
    const cells = k.cells.sub(max(k.cells.sub(2.5), 0.0).mul(0.7)).toVar()
    const p = at.mul(cells).toVar()
    const strain = float(0.0).toVar()
    const wound = p.add(t.mul(0.08)).toVar()
    const scale = float(0.44).toVar()
    Loop(5, ({ i }) => {
        const width = u.pixels.mul(0.25).div(cells.mul(scale))
        const fade = smoothstep(4.0, 8.0, width).mul(dense.mul(smoothstep(0.5, 1.1, scale)).oneMinus()).toVar()
        If(fade.lessThanEqual(0.0), () => { Break() })
        const site = wound.mul(scale).add(float(i).mul(0.39)).add(t.yzx.mul(0.055)).toVar()
        const h = hashCell(floor(site), salted(u, 140).add(uint(i))).toVar()
        const r = fract(site).sub(h.xyz.mul(0.08).add(0.46)).toVar()
        // Dies inside each cube, before the next eddy takes over
        const reach = max(float(1.0).sub(dot(r, r).div(0.46 * 0.46)), 0.0).toVar()
        const angle = reach.mul(reach).mul(h.w.mul(6.3).add(t.x.mul(1.45))).mul(fade).div(strain.add(1.0)).toVar()
        strain.addAssign(abs(angle).mul(reach.oneMinus()).mul(1.15))
        const along = r.sub(at.mul(dot(at, r))).toVar()
        const shift = along.mul(cos(angle).sub(1.0)).add(cross(at, along).mul(sin(angle)))
        const stretch = max(h.z.sub(0.6), 0.0).mul(1.1)
        wound.addAssign(shift.mul(vec3(stretch.add(1.0), stretch.mul(0.8).oneMinus(), stretch.add(1.0))).div(scale))
        scale.mulAssign(1.36)
    })
    const roll = swing(askew(wound.mul(0.7)).add(t.mul(0.32)), salted(u, 150)).toVar()
    const lift = swing(askew(wound.mul(1.28)).sub(t.yxz.mul(0.26)), salted(u, 151)).toVar()
    const stream = wound.mul(vec3(0.55, 1.6, 0.55)).add(vec3(lift.mul(0.29), roll.mul(1.16), roll.mul(0.4)))
    // Overlapping turns squeeze the finer octaves below an art pixel
    const frequency = cells.mul(strain.mul(11.0).add(2.45)).toVar()
    const giantHeat = smoothstep(1.15, 1.8, k.cells).oneMinus().mul(0.099)
    const flame = grain(stream, t.yxz, u, k, frequency).add(roll.mul(0.42)).toVar()
    // On a few huge cells a flat bright band hides the curls, so there it rises with the flame
    const few = smoothstep(2.2, 3.2, k.cells).oneMinus().mul(smoothstep(0.55, 0.75, k.contrast)).toVar()
    const flat = smoothstep(-0.49, 0.5, flame).sub(0.5).toVar()
    const band = flat.add(min(flame.mul(0.36), 0.45).sub(flat).mul(few).mul(step(0.0, flame)))
    const thread = smoothstep(0.01, 0.18, abs(flame.add(lift.mul(0.12)))).oneMinus().sub(0.15)
    const line = smoothstep(1.5, 8.0, u.pixels.div(frequency)).mul(0.72).add(0.28)
    const broad = patches(at, t, u, k).toVar()
    const heat = band.mul(0.45).add(flame.mul(0.16)).add(broad.sub(max(broad, 0.0).mul(few).mul(0.6)).mul(0.36))
    const lit = heat.add(giantHeat).add(0.51).toVar()
    const eased = lit.sub(max(lit.sub(0.58), 0.0).mul(few).mul(0.3))
    return clamp(eased.add(thread.mul(line).mul(k.threads).mul(0.46)), 0.0, 1.0)
}
