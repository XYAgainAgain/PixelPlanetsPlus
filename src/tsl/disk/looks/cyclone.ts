import { clamp, cos, float, fract, max, min, mix, smoothstep } from 'three/tsl'
import type { DiskLook } from '../kit'

const TAU = 2 * Math.PI

export const cyclone: DiskLook = (kit) => ({
    grain: (place) => kit.streaks(place).sub(0.5).mul(mix(0.6, 1.5, kit.u.detail)),
    matter: (place, rough) => {
        const { u } = kit
        const { folds, turn, radius, blur } = place
        const some = min(u.arms, 1.0)
        // In arm spacings: x is 0 just ahead of a wall and 1 on the next
        const phase = turn.add(u.winding.mul(folds).mul(0.1)).sub(u.inner.div(radius).mul(0.65)).mul(u.arms).sub(u.armPhase).toVar()
        const at = fract(phase).toVar()
        // 0 on both sides of the wall, so noise can't fray its edge
        const loose = float(1.0).sub(at).mul(smoothstep(0.0, 0.15, at))
        const x = fract(phase.add(rough.x.mul(loose).mul(0.35))).toVar()
        const comb = cos(turn.mul(7.0).add(folds.mul(3.0)).add(kit.moved(7)).mul(TAU).add(cos(x.mul(TAU)).mul(2.2).mul(some)).add(rough.y.mul(2.5))).toVar()
        const width = max(blur.mul(u.arms).div(radius.mul(TAU * 0.7)), 0.035)
        const wall = clamp(float(1.0).sub(x).div(width), 0.0, 1.0)
        const shape = mix(smoothstep(-0.2, 0.8, comb), smoothstep(0.22, 0.92, x).mul(wall), some).toVar()
        const fine = kit.visible(float(0.1), place).toVar()
        const rain = smoothstep(0.55, 0.95, comb).mul(smoothstep(0.07, 0.18, x)).mul(float(1.0).sub(shape)).mul(fine)
        const tear = max(comb.negate(), 0.0).mul(float(1.0).sub(x)).mul(fine)
        const eye = float(1.0).sub(smoothstep(0.04, 0.24, folds.add(rough.x.mul(0.2)).sub(shape.mul(0.12)))).toVar()
        const { clear, wake } = kit.lanes(place, rough.x.mul(0.5))
        const thin = float(1.0).sub(smoothstep(0.72, 1.0, place.across.sub(shape.mul(0.16)).add(rough.x.mul(0.2))))
        const body = shape.mul(1.7).add(rain.mul(0.75)).sub(tear.mul(1.2)).add(eye.mul(1.2)).add(u.density.mul(1.6)).sub(1.15)
        return {
            solid: clamp(body, 0.0, 1.0).mul(thin).mul(clear).add(wake.mul(0.8)),
            dark: () => {
                const lead = smoothstep(0.78, 0.92, x).mul(wall).mul(some)
                return float(1.08).sub(shape.mul(0.55)).sub(lead.mul(0.62)).sub(rain.mul(0.45)).sub(eye.mul(0.15)).sub(rough.y.mul(0.3))
            },
            hot: () => smoothstep(0.84, 0.95, x).mul(wall).mul(some).mul(0.22).add(wake.mul(0.35)),
        }
    },
})
