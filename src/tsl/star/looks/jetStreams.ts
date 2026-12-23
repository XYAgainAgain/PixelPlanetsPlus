import { If, Loop, clamp, cos, cross, dot, float, floor, fract, max, mix, mod, normalize, sin, smoothstep, sqrt, uint, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, hashCell, ridge, salted, swing } from '../noise'
import type { StarShared, SurfaceKnobs } from '../uniforms'
import { TAU, loopOrbit, orbit } from './parts'

const VORTEX_RADIUS = 0.41

const turnAround = (offset: NV3, normal: NV3, angle: NF): NV3 =>
    offset.mul(cos(angle)).add(cross(normal, offset).mul(sin(angle)))

export const jetStreams = (at: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const scale = k.cells.mul(0.68).add(0.60).toVar()

    const shearAngle = at.y.mul(1.35).add(sin(at.y.mul(Math.PI)).mul(0.45)).toVar()
    const sc = cos(shearAngle)
    const ss = sin(shearAngle)
    const swirled = vec3(at.x.mul(sc).sub(at.z.mul(ss)), at.y, at.x.mul(ss).add(at.z.mul(sc))).toVar()

    Loop(4, ({ i }) => {
        const fi = float(i).toVar()
        const vScale = scale.mul(float(0.58).add(fi.mul(0.52))).toVar()
        const vAt = swirled.mul(vScale).add(vec3(fi.mul(1.73), fi.mul(3.11), fi.mul(2.39))).toVar()
        const vCell = floor(vAt).toVar()
        const h = hashCell(vCell, salted(u, 40).add(uint(i))).toVar()
        const dir = float(1.0).sub(mod(fi, 2.0).mul(2.0))
        const vTurn = fract(u.phase.mul(u.churns)).mul(TAU).mul(dir).mul(h.w).add(h.x.mul(TAU)).toVar()
        // Stays in [0.41, 0.59], so an eddy of VORTEX_RADIUS stays inside its cell
        const center = h.xyz.mul(0.12).add(0.44).add(vec3(sin(vTurn), cos(vTurn), sin(vTurn.add(2.0943951))).mul(0.03))
        const offset = vAt.sub(vCell).sub(center).toVar()
        const reach = float(1.0).sub(dot(offset, offset).div(VORTEX_RADIUS * VORTEX_RADIUS)).toVar()
        If(reach.greaterThan(0.0), () => {
            const normal = vec3(swirled).toVar()
            const along = offset.sub(normal.mul(dot(offset, normal))).toVar()
            const pull = reach.mul(sqrt(max(reach, 0.0)))
            const twist = pull.mul(float(5.2).sub(fi.mul(0.85))).mul(h.w).mul(float(0.72).add(sin(vTurn).mul(0.28)))
            swirled.assign(normalize(normal.add(turnAround(along, normal, twist).sub(along).div(vScale))))
        })
    })

    const stretch = vec3(swirled.x.mul(0.55), swirled.y.mul(1.55), swirled.z.mul(0.55)).toVar()
    const wBase = askew(stretch.mul(scale)).toVar()
    const w = vec3(
        swing(wBase.add(orbit(u, 1, 0.50, 0.0)), salted(u, 45)),
        swing(wBase.add(orbit(u, -1, 0.50, 2.1)).add(vec3(4.1, 2.7, 6.3)), salted(u, 46)),
        swing(wBase.add(orbit(u, 1, 0.50, 4.2)).add(vec3(6.9, 1.5, 3.7)), salted(u, 47)),
    ).toVar()
    const advected = normalize(swirled.add(cross(swirled, w).mul(0.36))).toVar()
    const flowStretch = vec3(advected.x.mul(0.52), advected.y.mul(1.62), advected.z.mul(0.52)).toVar()

    const sum = float(0.0).toVar()
    const normSq = float(0.0).toVar()
    const weight = float(0.54).toVar()
    const p0 = float(0.0).toVar()
    const p1 = float(0.0).toVar()
    const place = askew(flowStretch.mul(scale.mul(1.15))).toVar()
    Loop(k.octaves, ({ i }) => {
        const fi = float(i).toVar()
        const n = swing(place.add(loopOrbit(u, fi, 0.48)), salted(u, 50).add(uint(i))).toVar()
        If(i.equal(0), () => { p0.assign(n) }).ElseIf(i.equal(1), () => { p1.assign(n) })
        sum.addAssign(n.mul(weight))
        normSq.addAssign(weight.mul(weight))
        place.assign(askew(place).mul(1.98).add(vec3(3.1, 5.7, 2.3)))
        weight.mulAssign(0.46)
    })
    const f = sum.div(sqrt(max(normSq, 0.0001))).toVar()

    const ribRaw = swing(askew(flowStretch.mul(scale.mul(0.75))).add(orbit(u, -1, 0.40, 1.8)), salted(u, 48))
    const ribField = ribRaw.mul(0.78).add(p0.mul(0.50)).add(p1.mul(0.24))
    const ribRidge = ridge(ribField.mul(1.42)).toVar()
    const strand = smoothstep(0.76, 0.96, ribRidge).toVar()
    const strandHalo = smoothstep(0.50, 0.86, ribRidge)

    const patch = swing(
        askew(vec3(swirled.x.mul(0.70), swirled.y.mul(1.35), swirled.z.mul(0.70)).mul(1.45)).add(orbit(u, -1, 0.28, 3.1)),
        salted(u, 49),
    ).mul(0.22).mul(k.patches)

    const body = float(0.47).add(f.mul(0.36)).add(w.x.mul(0.14)).add(patch).toVar()
    const bc = clamp(body, 0.0, 1.0).toVar()
    const curved = mix(body, bc.mul(bc).mul(float(3.0).sub(bc.mul(2.0))), 0.60).toVar()

    const dark = max(k.threads.negate(), 0.0).toVar()
    const bright = max(k.threads, 0.0).toVar()
    const flare = smoothstep(0.62, 0.86, curved).mul(0.24).mul(float(1.0).sub(strand.mul(dark)))
    const riftDark = strand.mul(0.35).add(strandHalo.mul(0.09)).mul(dark)
    const ribbonBright = strand.mul(0.36).add(strandHalo.mul(0.09)).mul(bright)

    return clamp(
        curved.add(flare).sub(riftDark).add(ribbonBright).add(dark.mul(0.045)).sub(bright.mul(0.055)),
        0.0,
        1.0,
    )
}
