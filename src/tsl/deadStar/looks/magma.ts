import { If, abs, clamp, cross, dot, exp, float, floor, length, max, min, normalize, select, smoothstep, sqrt, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { hashCell } from '../../star/noise'
import type { DeadShared } from '../uniforms'
import { askew, cellNoise, chord, drift, eachEvent, grain, hotSpots, salted, slopedNoise } from './parts'
import type { Crust } from './contract'

// Radians around the epicenter
const CRACKS = [0, 0.75, 2.05] as const

/* x: how far the seams are forced open, 0–1. y: the front. z: star radii inside a fresh crack, negative outside one. */
const splitAt = (at: NV3, bent: NV3, thin: NF, u: DeadShared): NV3 => {
    const out = vec3(0.0, 0.0, -9.0).toVar()
    eachEvent(u, (spot, age, strength) => {
        const far = chord(at, spot).toVar()
        const power = sqrt(strength).toVar()
        const behind = age.mul(2.6).add(0.1).sub(far).toVar()
        const torn = smoothstep(0.0, 0.2, behind).mul(exp(max(behind, 0.0).mul(-1.3))).mul(power).toVar()
        const crack = float(-9.0).toVar()
        If(torn.greaterThan(0.02).and(far.lessThan(1.25)), () => {
            const die = hashCell(floor(spot.mul(64.0)), salted(u, 243)).toVar()
            const right = normalize(cross(spot, die.xyz.sub(0.4997))).toVar()
            const up = cross(spot, right).toVar()
            for (const angle of CRACKS) {
                const plane = normalize(right.mul(Math.cos(angle)).add(up.mul(Math.sin(angle))).add(die.zxy.sub(0.5).mul(0.7))).toVar()
                const long = select(dot(at, cross(spot, plane)).greaterThan(0.0), 1.25, 0.65)
                const wide = float(1.0).sub(far.div(long)).mul(0.125).mul(torn).toVar()
                crack.assign(max(crack, wide.add(thin.mul(smoothstep(0.0, 0.015, wide))).sub(abs(dot(bent.sub(spot), plane)))))
            }
        })
        out.assign(max(out, vec3(torn, smoothstep(0.0, 0.14, abs(behind.sub(0.05))).oneMinus().mul(power), crack)))
    })
    return out
}

export const magma: Crust = (u, k) => (at) => {
    const slow = cellNoise(askew(at.mul(k.cells.mul(0.75))).add(drift(u, 1, 0.55)), salted(u, 240)).toVar()
    const place = at.mul(k.cells.mul(0.7)).add(slow.yzx.mul(0.16)).toVar()
    const a = slopedNoise(askew(place), salted(u, 241)).toVar()
    const b = slopedNoise(askew(place).add(7.3), salted(u, 242)).toVar()
    const away = (value: NF, slope: NV3): NF => abs(value).div(length(slope).add(0.35)).toVar()
    const [one, two] = [away(a.w, a.xyz), away(b.w, b.xyz)]
    const net = one.mul(two).div(one.add(two).add(0.001)).toVar()
    const thin = float(0.8).div(u.pixels).toVar()
    const split = splitAt(at, at.add(vec3(a.w, b.w, a.w.sub(b.w)).mul(0.24)), thin, u).toVar()

    const breath = k.open.mul(1.3).sub(0.4).add(slow.x.mul(0.8)).mul(smoothstep(0.0, 0.05, k.open)).toVar()
    const wide = max(breath, 0.0).mul(0.07).add(split.x.mul(0.055)).toVar()
    const seam = wide.add(thin.mul(smoothstep(0.0, 0.02, wide))).sub(net).toVar()
    const molten = max(seam, split.z).toVar()
    // A core thinner than an art pixel breaks into dots
    const heart = wide.sub(0.032).mul(0.55).add(split.y.mul(0.02)).toVar()
    const core = max(select(heart.greaterThan(float(1.0).div(u.pixels)), heart.sub(net), float(-1.0)), split.z.sub(thin).sub(max(float(0.045), float(2.0).div(u.pixels))))

    const plate = select(a.w.greaterThan(0.0), float(0.1), float(-0.06)).add(select(b.w.greaterThan(0.0), float(0.05), float(-0.05)))
    const warm = smoothstep(0.0, 0.16, net.sub(wide)).oneMinus().mul(clamp(breath.add(split.x), 0.0, 1.0))
    const fine = k.cells.mul(2.1)
    const scabs = grain(u, at.mul(fine), fine, min(float(k.octaves).sub(2.0), 3.0), 244, 0.12).mul(0.5)
    return {
        heat: float(0.2).add(scabs).add(slow.z.mul(0.08)).add(plate).add(warm.mul(0.34)).add(hotSpots(at, k).mul(0.42)).add(split.y.mul(0.24)),
        line: select(molten.greaterThan(0.0), select(core.greaterThan(0.0), 1.0, 0.5), float(0.0)),
    }
}
