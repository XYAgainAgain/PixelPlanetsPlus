import { clamp, float, smoothstep } from 'three/tsl'
import type { DiskLook } from '../kit'

export const gas: DiskLook = (kit) => ({
    grain: (place) => kit.field(place).smooth(place.radius, float(0.16), 7, 200, place.lift).sub(0.5).mul(kit.u.detail.add(0.4)),
    matter: (place, rough) => {
        const arm = kit.arm(place, rough.y.mul(0.2)).toVar()
        const { clear, wake } = kit.lanes(place)
        const fade = float(1.0).sub(smoothstep(0.25, 1.0, place.across.add(rough.x.mul(0.2))))
        return {
            solid: clamp(arm.sub(0.5).mul(0.5).add(rough.x.mul(0.6)).add(kit.u.density).mul(fade), 0.0, 1.0).mul(clear).add(wake.mul(0.5)),
            dark: () => float(0.42).sub(arm.sub(0.5).mul(0.5)).sub(rough.x.mul(0.6)),
        }
    },
})
