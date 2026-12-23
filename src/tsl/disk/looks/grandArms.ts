import { abs, clamp, cos, float, fract, min, mix, smoothstep, step } from 'three/tsl'
import type { DiskLook } from '../kit'

const TAU = 2 * Math.PI

export const grandArms: DiskLook = (kit) => ({
    grain: (place) => kit.streaks(place).sub(0.5).mul(mix(0.5, 1.6, kit.u.detail)),
    matter: (place, rough) => {
        const at = kit.wound(place).toVar()
        const gate = min(kit.u.arms, 1.0).toVar()
        // Arm phase, 0 at the crest
        const a = fract(at.mul(kit.u.arms).sub(kit.u.armPhase).add(rough.y.mul(0.22))).toVar()
        const crest = cos(a.mul(TAU)).mul(0.5).mul(gate).add(0.5).toVar()
        const { clear, wake: rawWake } = kit.lanes(place, rough.x.mul(0.5))
        const wake = rawWake.toVar()
        const lane = smoothstep(0.72, 0.82, a).mul(float(1.0).sub(smoothstep(0.92, 1.0, a))).mul(gate).toVar()
        const lean = place.folds.mul(kit.u.arms).mul(0.5).toVar()
        const r = a.sub(lean).toVar()
        const slow = cos(r.mul(TAU * 2.0)).toVar()
        const slow2 = cos(r.mul(TAU * 3.0).add(2.0))
        const wide = clamp(slow.mul(0.35).add(rough.x.mul(0.6)).add(0.5), 0.0, 1.0).toVar()
        const long = clamp(slow2.mul(0.4).sub(rough.x.mul(0.5)).add(0.5), 0.0, 1.0)
        const p = fract(a.mul(5.0).sub(place.folds.mul(kit.u.arms).mul(2.5)).add(slow.mul(0.18)).add(0.5)).toVar()
        const d = abs(p.sub(0.5)).toVar()
        // Along a plume, from the arm's outer edge to mid-gap
        const t = clamp(a.sub(0.26).div(mix(0.29, 0.44, long)), 0.0, 1.0).toVar()
        const omt = float(1.0).sub(t).toVar()
        const w = mix(0.035, 0.06, wide).mul(omt).add(0.004).toVar()
        const profile = float(1.0).sub(smoothstep(w.mul(0.4), w, d)).mul(omt).mul(gate).toVar()
        const plume = profile.mul(mix(0.75, 1.0, wide)).toVar()
        const side = clamp(p.sub(0.5).div(w), -1.0, 1.0)
        // With arms, crest is 0 at a = 0.5, so switching the edge there shows no seam
        const thick = smoothstep(mix(0.36, mix(0.42, 0.3, step(0.5, a)), gate), 0.85, crest)
        const body = thick.mul(1.2).add(kit.u.density.mul(1.3)).add(rough.x.mul(0.35)).sub(mix(0.75, 0.98, gate))
        const thin = float(1.0).sub(smoothstep(0.8, 1.0, place.across.add(rough.x.mul(0.2))))
        return {
            solid: clamp(body.add(plume).add(lane.mul(0.5)), 0.0, 1.0).mul(thin).mul(clear).add(wake.mul(0.8)),
            dark: () => float(0.5).sub(crest.sub(0.5).mul(0.8)).add(lane.mul(0.45)).sub(rough.y.mul(0.3)).sub(side.mul(0.35).mul(profile)),
            hot: () => wake.mul(0.35),
        }
    },
})