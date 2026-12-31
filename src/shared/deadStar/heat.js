import { If, dot, float, max, min, mix, select, smoothstep, sqrt, vec3 } from 'three/tsl'
import { salted, swing } from '../star/parts.js'
import { patchAt, ringAt } from './parts.js'

const FLOOR = 0.36
// The second face's middle, near the equator so a turn shows both
const SECOND = [0.963, 0.27, 0]

const wear = (heat, lift, facing, samples, { contrast, warmth, limb, bend }) => {
    heat.assign(heat.sub(0.5).mul(contrast.mul(1.6)).add(0.66).add(warmth).add(lift))
    heat.assign(max(heat.sub(float(1.0).sub(facing).mul(limb).mul(0.8)), min(heat, FLOOR)))
    const thin = max(float(0.05), float(1.7).div(samples)).toVar()
    const rim = smoothstep(thin, thin.mul(2.2), float(1.0).sub(sqrt(max(float(1.0).sub(facing.mul(facing)), 0.0)))).oneMinus()
    heat.addAssign(rim.mul(bend.sub(1.0)).mul(1.1))
}

export const dwarfHeat = ({ direction: at, facing, seed, samples, knobs: k, ripples = null, crystal = null, quakes = null, soft = false }) => {
    const heat = float(0.5).toVar()
    const line = float(0.0).toVar()
    const dark = float(0.0).toVar()
    const soot = float(0.0).toVar()
    const face = float(0.0).toVar()
    const bare = k.ripples.greaterThan(0.0)
    if (ripples) If(crystal ? bare.and(k.grown.lessThan(1.0)) : bare, () => {
        const ink = ripples(at)
        heat.assign(ink.heat.sub(0.5).mul(k.ripples).add(0.5))
        if (ink.line) line.assign(ink.line)
        if (ink.dark) dark.assign(ink.dark)
    })
    if (crystal) If(k.grown.greaterThan(0.0), () => {
        const ink = crystal(at)
        const solid = ink.solid.toVar()
        heat.assign(mix(heat, ink.heat, solid))
        line.assign(mix(line, ink.line ?? float(0.0), solid))
        dark.assign(mix(dark, ink.dark ?? float(0.0), solid))
    })
    If(k.twoFaced.greaterThan(0.0), () => {
        const side = dot(at, vec3(...SECOND)).toVar()
        // Past both ends, so 0 and 1 leave one face
        const edge = float(1.0).sub(k.twoFaced.mul(2.0)).mul(1.35).toVar()
        If(side.greaterThan(edge.sub(0.34)), () => {
            const ragged = swing(at.mul(3.1), salted(seed, 180)).mul(0.24).add(swing(at.mul(8.3), salted(seed, 181)).mul(0.1))
            face.assign(soft ? smoothstep(-0.03, 0.03, side.add(ragged).sub(edge)) : select(side.add(ragged).greaterThan(edge), 1.0, 0.0))
        })
    })
    If(k.scars.greaterThan(0.0), () => {
        const torn = swing(at.mul(7.0), salted(seed, 183)).toVar()
        const smear = swing(vec3(at.x.mul(1.5), at.y.mul(4.6).add(torn.mul(0.35)), at.z.mul(1.5)), salted(seed, 182))
        soot.assign(smear.add(torn.mul(0.22)).sub(float(0.62).sub(k.scars.mul(1.15))).mul(3.4))
    })
    wear(heat, quakes ? ringAt(at, quakes).mul(0.75) : float(0.0), facing, samples, k)
    return { heat, dark, line, soot, face }
}

export const neutronHeat = ({ direction: at, facing, samples, knobs, look, quakes = null }) => {
    const ink = look(at)
    const heat = ink.heat.toVar()
    const line = (ink.line ?? float(0.0)).toVar()
    const dark = (ink.dark ?? float(0.0)).toVar()
    wear(heat, quakes ? patchAt(at, quakes).mul(0.7) : float(0.0), facing, samples, knobs)
    return { heat, dark, line }
}
