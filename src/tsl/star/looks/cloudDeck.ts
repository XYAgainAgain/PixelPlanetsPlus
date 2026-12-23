import { If, Loop, asin, clamp, cos, cross, float, fract, int, length, max, min, mix, select, sin, smoothstep, sqrt, uint, vec2, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, drift, hashCell, ridge, salted, swing } from '../noise'
import type { Field } from '../surface'
import type { StarShared, SurfaceKnobs } from '../uniforms'

const STORMS = 6
const WIDE = 1.75

// In storm radii
const REACH = 1.9

const spun = (at: NV3, angle: NF): NV3 => vec3(
    at.x.mul(cos(angle)).add(at.z.mul(sin(angle))), at.y, at.z.mul(cos(angle)).sub(at.x.mul(sin(angle))),
)

export const cloudDeck: Field = (at: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const lap = fract(u.phase.mul(u.churns)).mul(2 * Math.PI).toVar()
    const start = float(u.salt.bitAnd(uint(1023))).mul(2 * Math.PI / 1024).toVar()
    // Radians
    const wind = (height: NF): NF => sin(lap.add(height.mul(7.0)).add(start)).add(sin(lap.negate().add(height.mul(17.0)).add(start.mul(3.0))).mul(0.45)).mul(0.17)
    const place = spun(at, wind(at.y)).toVar()

    // Above 0 adds cloud, below 0 adds glow
    const eye = float(0.0).toVar()
    Loop({ start: int(0), end: int(STORMS), type: 'int', condition: '<' }, ({ i }) => {
        const h = hashCell(vec3(float(i), 11.0, 3.0), salted(u, 80)).toVar()
        const height = h.x.sub(0.5).mul(1.6).toVar()
        const size = mix(0.09, 0.24, h.z.mul(h.z)).toVar()
        const across = sqrt(float(1.0).sub(height.mul(height))).toVar()
        const lon = h.y.mul(2 * Math.PI).toVar()
        const center = vec3(sin(lon).mul(across), height, cos(lon).mul(across)).toVar()
        const away = spun(at, wind(height)).sub(center).toVar()
        const reach = length(vec3(away.x, away.y.mul(WIDE), away.z)).div(size.mul(WIDE)).toVar()
        If(reach.lessThan(REACH), () => {
            const fall = float(1.0).sub(reach.div(REACH)).toVar()
            const angle = fall.mul(fall).mul(select(height.lessThan(0.0), float(-4.5), float(4.5))).toVar()
            place.addAssign(away.mul(cos(angle).sub(1.0)).add(cross(center, away).mul(sin(angle))))
            const core = smoothstep(0.45, 0.8, reach).oneMinus()
            const collar = smoothstep(0.6, 0.95, reach).mul(smoothstep(1.05, 1.5, reach).oneMinus())
            eye.addAssign(core.sub(collar.mul(0.8)).mul(h.w.mul(0.15).add(0.85)).mul(h.w))
        })
    })

    const long = vec3(1.0, 2.6, 1.0)
    const curl = vec2(
        swing(place.mul(long).mul(k.cells.mul(0.7)).add(drift(u, 1, 0.3)), salted(u, 81)),
        swing(place.mul(long).mul(k.cells.mul(0.7)).add(drift(u, -1, 0.3, 2.0)), salted(u, 82)),
    ).toVar()
    const lat = asin(clamp(place.y.add(curl.x.mul(0.09)), -1.0, 1.0)).toVar()
    const rung = lat.mul(lat).mul(0.25).add(1.0).mul(lat).mul(k.cells.mul(1.1).add(6.0)).add(start)
    const band = sin(rung.add(swing(vec3(lat.mul(2.2), 5.0, 9.0), salted(u, 83)).mul(2.2))).toVar()

    const torn = float(0.0).toVar()
    const weight = float(0.5).toVar()
    const read = askew(place.add(vec3(curl.y, curl.x.mul(0.35), curl.y.negate()).mul(0.16)).mul(vec3(1.0, 3.2, 1.0)).mul(k.cells)).toVar()
    const east = drift(u, 1, 0.25).toVar()
    const west = drift(u, -1, 0.25).toVar()
    Loop(k.octaves, ({ i }) => {
        torn.addAssign(swing(read.add(select(i.bitAnd(int(1)).equal(int(0)), east, west)), salted(u, 84).add(uint(i))).mul(weight))
        read.assign(askew(read).mul(2.13).add(4.7))
        weight.mulAssign(0.55)
    })

    const patch = swing(at.mul(1.4).add(drift(u, -1, 0.25)), salted(u, 95)).mul(k.patches).mul(0.25)
    const cloud = band.mul(0.36).add(torn.mul(0.75)).add(patch).add(eye.mul(0.42)).add(k.cover.sub(0.45).mul(1.15)).toVar()

    const coals = ridge(swing(askew(place.mul(vec3(1.0, 1.7, 1.0)).mul(k.cells.mul(1.9)).add(curl.y.mul(0.5))).add(drift(u, -1, 0.35)), salted(u, 96))).toVar()
    const glow = smoothstep(0.0, 0.7, cloud.negate()).mul(0.3).add(0.48).add(coals.sub(0.72).mul(0.5))
    const top = float(0.44).sub(smoothstep(0.0, 0.2, cloud).mul(0.14)).sub(smoothstep(0.2, 0.9, cloud).mul(0.12)).add(torn.add(curl.x.mul(0.4)).mul(0.24))
    const heat = select(cloud.lessThan(0.0), glow, top).toVar()

    const cells = k.cells.mul(1.25).toVar()
    const thin = max(float(0.025), cells.mul(4.0).div(u.pixels)).toVar()
    const crack = smoothstep(float(1.0).sub(thin), float(1.0).sub(thin.mul(0.4)), ridge(swing(askew(place.mul(cells).add(curl.x.mul(0.5))).add(drift(u, 1, 0.3, 3.0)), salted(u, 97)).add(torn.mul(0.55))))
        .mul(smoothstep(0.0, 0.35, curl.y)).toVar()
    heat.assign(select(k.threads.greaterThan(0.0), max(heat, crack.mul(k.threads.mul(0.4).add(0.42)).mul(min(k.threads.mul(8.0), 1.0))), mix(heat, 0.12, crack.mul(k.threads.negate()))))
    return clamp(heat, 0.0, 1.0) as NF
}
