import { abs, clamp, cos, float, fract, max, mix, select, sin, smoothstep, uint } from 'three/tsl'
import type { DiskLook, NF } from '../kit'

const TAU = 2 * Math.PI
const ARM_CURLS = 7
const CURL_RADIUS_SQ = 0.48 * 0.48

interface CurlSample {
    readonly dnW: NF
    readonly crest: NF
    readonly throat: NF
}

/* A periodic row along dn = 0. dn < 0 is dense dust, and dir flips the roll. */
const rollCurl = (s: NF, dn: NF, dir: NF, twist: NF, tilt: number): CurlSample => {
    const base = dn.sub(sin(fract(s).mul(TAU)).mul(dir).mul(0.09)).toVar()
    // Shear before wrapping: fall reaches 0 before ±0.5, so cells never seam
    const ds = fract(s.add(base.mul(dir).mul(tilt)).add(0.5)).sub(0.5).toVar()
    const d2 = ds.mul(ds).add(base.mul(base))
    const fall = clamp(float(1.0).sub(d2.div(CURL_RADIUS_SQ)), 0.0, 1.0).toVar()
    const angle = fall.mul(fall).mul(twist).mul(dir).toVar()
    const dnW = base.mul(cos(angle)).sub(ds.mul(sin(angle))).toVar()
    const active = smoothstep(0.03, 0.36, fall).toVar()
    // GLSL's smoothstep is undefined for edge0 >= edge1, so a falling step negates its input and edges
    const crest = smoothstep(-0.04, 0.09, dnW.negate()).mul(smoothstep(-0.07, 0.16, base)).mul(active).toVar()
    const throat = smoothstep(-0.04, 0.09, dnW).mul(smoothstep(-0.09, 0.14, base.negate())).mul(active).toVar()
    return { dnW, crest, throat }
}

export const curls: DiskLook = (kit) => {
    const { u } = kit
    return {
        grain: (place) => kit.streaks(place).sub(0.5),
        matter: (place, rough) => {
            const detail = u.detail
            const density = u.density
            const seedOff = float(u.seed.bitAnd(uint(1023))).div(1024.0).toVar()
            const wound = kit.wound(place)

            const bandPhase = select(
                u.arms.greaterThan(0.5),
                wound.mul(u.arms).sub(u.armPhase),
                place.folds.mul(2.15).add(seedOff.mul(2.0)),
            ).add(rough.y.mul(0.05))
            const armP = fract(bandPhase.add(0.5)).sub(0.5).toVar()
            const armSide = select(armP.lessThan(0.0), float(-1.0), float(1.0)).toVar()
            const curlCenter = mix(0.21, 0.24, place.across)
            const bandHalf = mix(0.41, 0.48, place.across)
            const armDn = abs(armP).sub(curlCenter).div(bandHalf).toVar()
            const armMove = select(armSide.lessThan(0.0), kit.moved(ARM_CURLS), kit.moved(ARM_CURLS, u.armTurns.mul(0.62)))
            const armS = place.turn.mul(ARM_CURLS).sub(place.folds.mul(0.45)).add(armMove)
                .add(seedOff).add(armSide.mul(0.25)).add(place.height.mul(0.14)).add(rough.x.mul(0.14)).toVar()
            const armTwist = mix(float(3.6), float(4.6), clamp(rough.x.mul(0.7).add(0.5), 0.0, 1.0)).mul(mix(0.84, 1.12, detail))
            const armCurl = rollCurl(armS, armDn, armSide, armTwist, 0.26)

            const curlVis = kit.visible(place.radius.mul(0.28), place).toVar()
            const armCrest = armCurl.crest.mul(curlVis).toVar()
            const armThroat = armCurl.throat.mul(curlVis).toVar()

            const ragged = armCrest.mul(0.28).sub(armThroat.mul(0.22)).add(rough.x.mul(0.32))
            const { clear, wake: wakeRaw } = kit.lanes(place, ragged)
            const wake = wakeRaw.toVar()

            const armFill = smoothstep(-0.06, 0.09, armCurl.dnW.negate()).toVar()
            const calmBase = clamp(density.sub(0.72).mul(0.55).add(rough.x.mul(0.06)), 0.0, 0.24)
            const armBody = clamp(density.mul(1.15).add(0.20).add(rough.x.mul(0.14)), 0.14, 1.0)
            const throatBed = armThroat.mul(0.38).mul(density.mul(0.7).add(0.35))
            const baseSolid = max(mix(calmBase, armBody, armFill), throatBed)
            const skin = float(1.0).sub(smoothstep(0.76, 1.0, abs(place.height)).mul(smoothstep(0.55, 0.95, place.across)).mul(0.35))
            const thin = float(1.0).sub(smoothstep(0.82, 1.0, place.across.add(rough.x.mul(0.12)).sub(armCrest.mul(0.08))))

            return {
                solid: clamp(baseSolid, 0.0, 1.0).mul(thin).mul(skin).mul(clear).add(wake.mul(0.85)),
                dark: () => {
                    const throat = armThroat.mul(float(1.0).sub(armCrest.mul(0.85)))
                    const fineVis = kit.visible(place.radius.mul(0.03), place)
                    const ripple = cos(fract(armS.mul(3.0)).mul(TAU).add(armCurl.dnW.mul(9.0))).mul(0.07).mul(detail).mul(fineVis).mul(armCrest)
                    const base = mix(float(0.53), float(0.43), armFill).sub(rough.y.mul(0.12))
                    return clamp(base.sub(armCrest.mul(0.40)).add(throat.mul(0.52)).sub(ripple), 0.0, 1.0)
                },
                hot: () => wake.mul(0.35).add(armCrest.mul(0.13).mul(smoothstep(0.06, 0.28, place.across))),
            }
        },
    }
}
