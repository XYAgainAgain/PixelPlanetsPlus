import { clamp, cos, float, floor, fract, log, max, mix, smoothstep, vec2 } from 'three/tsl'
import type { NF } from '../../common'
import type { DiskLook } from '../kit'

const TAU = 2 * Math.PI
// Rings per e-fold of radius
const RINGS = 4.6
// Share of the first ring where the inner rim cuts it
const FIRST = 0.35

export const rings: DiskLook = (kit) => ({
    grain: (place) => kit.streaks(place).sub(0.5).mul(mix(0.5, 1.5, kit.u.detail)),
    matter: (place, rough) => {
        const { u } = kit
        const seeded = float(u.seed.mod(997)).div(997.0)
        const arm = kit.arm(place, rough.y.mul(0.12)).toVar()
        const curl = cos(place.turn.mul(5.0).add(kit.moved(5)).add(place.folds.mul(2.2)).mul(TAU).add(rough.y.mul(3.0)))
        // Any stronger and the rings fold into zigzags
        const press = float(1.3).div(max(u.arms, 2.0))
        const at = place.folds.mul(RINGS).add(FIRST).add(arm.sub(0.5).mul(press)).add(curl.mul(0.1)).add(rough.x.mul(0.1)).toVar()

        // The index steps mid-gap, where no dust shows it
        const own = fract(floor(at).mul(vec2(0.755, 0.618)).add(vec2(seeded.mul(7.0), seeded))).toVar()
        const ridge = float(0.5).sub(cos(at.mul(TAU)).mul(0.5))
        const sides = cos(place.turn.add(kit.moved(1)).add(seeded).add(vec2(0.0, 0.37)).mul(TAU)).toVar()
        const swells = floor(log(mix(1.0, u.outer.div(u.inner), 0.6)).mul(RINGS).add(FIRST)).add(0.5)
        const away = at.sub(vec2(swells, swells.sub(1.0))).toVar()
        const crescent = clamp(sides.x.mul(1.2).sub(away.x.mul(away.x).mul(1.6)), 0.0, 1.0).toVar()
        const pinch = clamp(sides.y.mul(1.3).sub(away.y.mul(away.y).mul(2.0)), 0.0, 1.0)

        const wanted = mix(-0.1, 0.8, u.gaps).add(own.x.sub(0.5).mul(0.5)).sub(arm.sub(0.5).mul(0.35)).add(pinch.mul(0.5)).sub(crescent.mul(0.6))
        const soft = max(place.blur.mul(RINGS).div(place.radius).mul(1.5), 0.12)
        // From Gaps 0.25 up, a gap is at least one soft edge wide, or the step between two rings shows
        const cut = max(wanted, soft.mul(clamp(u.gaps.mul(4.0), 0.0, 1.0))).toVar()
        const ring = smoothstep(cut.sub(soft), cut.add(soft), ridge).toVar()
        const { clear, wake } = kit.lanes(place, rough.x.mul(0.3))
        const thin = clamp(float(1.0).sub(place.across).sub(rough.x.mul(0.2)).mul(5.5), 0.0, 1.0).toVar()
        const thick = clamp(u.density.mul(2.1).add(float(0.5).sub(own.y).mul(0.5)).add(arm.sub(0.5).mul(0.4)).add(crescent.mul(0.5)), 0.12, 1.0).toVar()
        const groove = (): NF => cos(at.mul(4.0 * TAU)).mul(u.detail).mul(kit.visible(place.radius.div(RINGS * 4), place))
        return {
            solid: thick.mul(ring).mul(thin).mul(clear).add(wake.mul(0.8)),
            dark: () => {
                const tone = mix(own.y.mul(0.85), 0.0, crescent).sub(arm.sub(0.5).mul(0.75)).sub(place.across.mul(0.45)).sub(rough.y.mul(0.2)).add(groove().mul(0.35))
                // Sparse bright dots on black read as olive, so thin dust and ring edges go dim
                const faint = float(3.0).sub(thick).sub(thin).sub(ridge).mul(0.5)
                return tone.add(faint).add(float(1.0).sub(place.height.mul(place.height)).mul(0.3))
            },
            hot: () => wake.mul(0.35).add(crescent.mul(0.08)),
        }
    },
})
