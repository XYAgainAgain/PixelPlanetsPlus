import { If, Loop, clamp, cos, float, fract, mix, sin, smoothstep, uint, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, ridge, salted, swing } from '../noise'
import type { Field } from '../surface'
import type { StarShared, SurfaceKnobs } from '../uniforms'

const churnAngle = (u: StarShared): NF => fract(u.phase).mul(u.churns).mul(2 * Math.PI).toVar()

const orbit = (angle: NF, reach: number): NV3 => vec3(sin(angle), cos(angle), sin(angle.add(2.1))).mul(reach)

const grain = (at: NV3, frequency: NF, angle: NF, u: StarShared, k: SurfaceKnobs, salt: number): NF => {
    const place = at.toVar()
    const scale = frequency.toVar()
    const direction = float(1).toVar()
    const weight = float(0.6).toVar()
    const sum = float(0).toVar()
    const low = u.pixels.mul(0.18).toVar()
    const high = u.pixels.mul(0.38).toVar()
    Loop(k.octaves, ({ i }) => {
        // Undersampled detail turns into moving specks
        If(scale.lessThan(high), () => {
            const phase = angle.mul(direction).add(float(i).mul(2.31)).toVar()
            const sample = swing(place.add(orbit(phase, 0.33)), salted(u, salt).add(uint(i)))
            const visible = smoothstep(low, high, scale).oneMinus()
            sum.addAssign(sample.mul(weight).mul(visible))
        })
        place.assign(askew(place).mul(2.07).add(3.7))
        scale.mulAssign(2.07)
        direction.mulAssign(-1)
        weight.mulAssign(0.48)
    })
    return sum
}

export const taffy: Field = (at, u, k) => {
    const angle = churnAngle(u)
    const giant = smoothstep(1.1, 1.87, k.cells).oneMinus().toVar()
    const dense = smoothstep(2.85, 5, k.cells).toVar()
    const reach = mix(1, 0.64, dense).toVar()
    const scale = k.cells.mul(mix(1, 0.73, dense)).toVar()
    const p = askew(at).mul(scale).toVar()
    const broad = swing(askew(p).mul(0.39).add(orbit(angle, 0.15).mul(reach)), salted(u, 301)).toVar()
    const curl = swing(p.mul(0.63).add(orbit(angle.negate().add(1.9), 0.2).mul(reach)), salted(u, 302)).toVar()
    const twist = broad.mul(2.6).add(curl.mul(1.65)).mul(mix(1, 0.67, dense)).toVar()
    const c = cos(twist).toVar()
    const s = sin(twist).toVar()
    const curled = vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z).toVar()
    const shear = swing(askew(curled).mul(0.81).add(orbit(angle.add(0.7), 0.27).mul(reach)), salted(u, 303)).toVar()
    const ribbon = vec3(curled.x.mul(0.62).add(shear.mul(0.97)), curled.y.mul(1.29), curled.z.mul(0.69).sub(shear.mul(0.62))).toVar()
    const current = swing(ribbon.add(orbit(angle.negate().add(2.1), 0.36).mul(reach)), salted(u, 304)).toVar()
    const calm = smoothstep(-0.52, 0.18, broad.add(shear.mul(0.43)))
    const activity = mix(1, calm, dense).toVar()
    const detail = grain(askew(ribbon).mul(1.45), scale.mul(2.1), angle, u, k, 310)
        .mul(mix(1, 0.54, dense)).mul(activity).toVar()
    const thread = smoothstep(mix(0.73, 0.59, dense), 0.975, ridge(current.add(detail.mul(0.38))))
    const peaks = smoothstep(0.26, 0.78, current.add(detail.mul(0.55)))
    const giantHeat = giant.mul(smoothstep(-0.45, 0.38, curl).sub(0.5).mul(0.21).add(0.18))
    const heat = current.mul(0.42).add(detail.mul(0.23)).add(0.48).add(peaks.mul(0.19)).add(giantHeat)
        .add(thread.mul(k.threads).mul(0.37).mul(activity)).add(broad.mul(k.patches).mul(mix(0.26, 0.16, giant)))
    return clamp(heat.sub(0.5).mul(giant.mul(0.52).add(1)).add(0.5), 0, 1)
}
