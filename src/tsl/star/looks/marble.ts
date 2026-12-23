import { If, Loop, clamp, float, length, max, mix, smoothstep, sqrt, uint, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, ridge, salted, swing } from '../noise'
import type { StarShared, SurfaceKnobs } from '../uniforms'
import { loopOrbit, orbit } from './parts'

export const marble = (at: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const warpScale = k.cells.mul(0.72).add(0.55).toVar()
    const cellScale = k.cells.mul(0.55).add(0.65).toVar()
    const fineScale = k.cells.mul(1.15).add(0.35).toVar()

    const qBase = askew(at.mul(warpScale)).toVar()
    const q = vec3(
        swing(qBase.add(orbit(u, 1, 0.48, 0.0)), salted(u, 1)),
        swing(qBase.add(orbit(u, -1, 0.48, 2.1)).add(vec3(3.7, 1.9, 5.3)), salted(u, 2)),
        swing(qBase.add(orbit(u, 1, 0.48, 4.2)).add(vec3(7.1, 4.3, 2.9)), salted(u, 3)),
    ).toVar()
    const cellEdge = smoothstep(0.45, 1.15, length(q)).toVar()

    const rBase = askew(at.mul(cellScale).add(q.mul(0.85))).toVar()
    const r = vec3(
        swing(rBase.add(orbit(u, -1, 0.44, 0.7)), salted(u, 4)),
        swing(rBase.add(orbit(u, 1, 0.44, 2.8)).add(vec3(5.1, 2.3, 6.7)), salted(u, 5)),
        swing(rBase.add(orbit(u, -1, 0.44, 4.9)).add(vec3(1.9, 6.4, 3.8)), salted(u, 6)),
    ).toVar()

    const sum = float(0.0).toVar()
    const normSq = float(0.0).toVar()
    const weight = float(0.52).toVar()
    const f0 = float(0.0).toVar()
    const f1 = float(0.0).toVar()
    const place = askew(at.mul(fineScale).add(q.mul(0.45)).add(r.mul(0.85))).toVar()
    Loop(k.octaves, ({ i }) => {
        const fi = float(i).toVar()
        const n = swing(place.add(loopOrbit(u, fi, 0.46)), salted(u, 10).add(uint(i))).toVar()
        If(i.equal(0), () => { f0.assign(n) }).ElseIf(i.equal(1), () => { f1.assign(n) })
        sum.addAssign(n.mul(weight))
        normSq.addAssign(weight.mul(weight))
        place.assign(askew(place).mul(2.13).add(vec3(2.7, 4.1, 1.9)))
        weight.mulAssign(0.48)
    })
    const f = sum.div(sqrt(max(normSq, 0.0001))).toVar()

    const veinField = r.y.mul(0.82).add(f0.mul(0.48)).add(f1.mul(0.22))
    const veinRidge = ridge(veinField.mul(1.35)).toVar()
    const veinCore = smoothstep(0.79, 0.97, veinRidge).toVar()
    const veinBank = smoothstep(0.56, 0.88, veinRidge)

    const patchRaw = swing(askew(at.mul(1.55)).add(orbit(u, -1, 0.24, 1.3)), salted(u, 8))
    const patchRagged = patchRaw.add(r.z.mul(0.28)).toVar()
    const umbra = smoothstep(0.46, 0.68, patchRagged.negate())
    const penumbra = smoothstep(0.28, 0.54, patchRagged.negate())
    const spotMask = umbra.mul(0.65).add(penumbra.mul(0.35)).mul(k.patches)

    const body = float(0.51)
        .add(f.mul(0.34))
        .add(r.x.mul(0.18))
        .add(patchRagged.mul(0.18).mul(k.patches))
        .sub(cellEdge.mul(0.14))
        .add(k.patches.mul(0.03))
        .toVar()
    const bc = clamp(body, 0.0, 1.0).toVar()
    const shaped = mix(body, bc.mul(bc).mul(float(3.0).sub(bc.mul(2.0))), 0.45).toVar()

    const dark = max(k.threads.negate(), 0.0).toVar()
    const bright = max(k.threads, 0.0).toVar()
    const peak = smoothstep(0.64, 0.88, shaped).mul(0.24).mul(float(1.0).sub(veinCore.mul(dark)))
    const veinDark = veinCore.mul(0.36).add(veinBank.mul(0.11)).mul(dark)
    const veinBright = veinCore.mul(0.34).add(veinBank.mul(0.08)).mul(bright)

    return clamp(
        shaped.add(peak).sub(spotMask.mul(0.24)).sub(veinDark).add(veinBright).add(dark.mul(0.04)).sub(bright.mul(0.05)),
        0.0,
        1.0,
    )
}
