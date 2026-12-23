import { abs, clamp, cos, float, fract, max, mix, smoothstep, vec2 } from 'three/tsl'
import type { DiskLook } from '../kit'

const TAU = 2 * Math.PI

export const marble: DiskLook = (kit) => ({
    grain: (place) => kit.streaks(place).sub(0.5).mul(mix(0.25, 0.9, kit.u.detail)),
    matter: (place, grain) => {
        const { u } = kit
        const comb = mix(0.35, 0.75, u.detail).toVar()
        const w = kit.wound(place).add(place.height.mul(0.06)).toVar()
        const across = clamp(place.across.sub(place.height.mul(place.height).mul(0.05)), 0.0, 1.0).toVar()
        const armPull = kit.arm(place, grain.y.mul(0.18)).sub(0.5).toVar()

        const move2 = kit.moved(2).toVar()
        const big = cos(vec2(
            fract(w.mul(2.0).add(move2).add(across.mul(0.55)).add(grain.y.mul(0.22))),
            fract(w.mul(3.0).add(kit.moved(3)).sub(across.mul(0.75)).add(grain.x.mul(0.2))),
        ).mul(TAU)).toVar()
        const rake = cos(across.mul(1.35).add(big.x.mul(0.25)).add(armPull.mul(0.4)).mul(TAU))
        const curl = cos(vec2(
            fract(w.mul(2.0).add(move2).sub(rake.mul(0.24).mul(comb)).add(armPull.mul(0.34)).add(grain.x.mul(0.16).mul(comb))),
            across.mul(1.05).sub(0.35).add(big.y.mul(0.36)).sub(armPull.mul(0.2)),
        ).mul(TAU)).toVar()
        const ink = curl.x.mul(0.42).add(curl.y.mul(0.34)).add(big.x.mul(big.y).mul(0.24)).add(armPull.mul(0.52)).add(grain.y.mul(0.1)).toVar()

        const island = smoothstep(0.2, 0.32, ink).toVar()
        const fromShore = max(float(0.26).sub(ink), 0.0)
        const ring1 = cos(fromShore.mul(1.75 * TAU)).toVar()
        const ring3 = ring1.mul(ring1.mul(ring1).mul(4.0).sub(3.0))
        const fineVis = float(1.0).sub(smoothstep(0.006, 0.0105, place.blur)).mul(u.detail)
        const coarseVis = float(1.0).sub(smoothstep(0.022, 0.038, place.blur))
        const nested = mix(ring1, ring1.mul(0.6).add(ring3.mul(0.4)), fineVis)
        const band = mix(float(1.0), nested, coarseVis.mul(float(1.0).sub(island))).toVar()

        const sway = big.y.mul(0.08).sub(armPull.mul(0.11)).add(clamp(ink, -0.3, 0.45).mul(0.09)).add(grain.x.mul(0.04).mul(comb))
        const veinOff = abs(fract(place.turn.add(kit.moved(1)).add(across.add(sway).mul(2.25))).sub(0.5)).toVar()
        const veinHalf = clamp(place.blur.mul(2.1).add(0.044), 0.058, 0.1).toVar()
        const vein = float(1.0).sub(smoothstep(veinHalf.mul(0.68), veinHalf, veinOff)).toVar()

        const { clear: rawClear, wake: rawWake } = kit.lanes(place, ink.mul(0.16).add(grain.x.mul(0.12)))
        const wake = rawWake.toVar()
        const clear = smoothstep(0.3, 0.75, rawClear)
        const thin = float(1.0).sub(smoothstep(0.89, 0.96, place.across.sub(ink.mul(0.07))))
        const sheet = ink.add(band.mul(0.1)).add(u.density.mul(1.35)).sub(0.52)
        const paper = smoothstep(-0.07, 0.07, sheet)
        const inked = max(paper, vein.mul(smoothstep(0.05, 0.25, u.density)))
        return {
            solid: inked.mul(thin).mul(clear).add(wake.mul(0.85)),
            dark: () => {
                const halo = float(1.0).sub(smoothstep(veinHalf, veinHalf.mul(1.85), veinOff))
                const agate = float(0.52).sub(island.mul(0.06)).sub(band.mul(0.34)).sub(halo.mul(0.18)).sub(grain.y.mul(0.08))
                return clamp(mix(agate, float(1.36), vein).sub(wake.mul(0.35)), 0.0, 1.4)
            },
            hot: () => wake.mul(0.38),
        }
    },
})
