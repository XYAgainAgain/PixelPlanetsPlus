import { clamp, cos, float, mix, smoothstep } from 'three/tsl'
import type { DiskLook } from '../kit'

const TAU = 2 * Math.PI

export const taffy: DiskLook = (kit) => ({
    grain: (place) => kit.streaks(place).sub(0.5).mul(mix(0.5, 1.6, kit.u.detail)),
    matter: (place, rough) => {
        const { across, folds, height } = place
        const along = kit.wound(place).add(kit.moved(1)).toVar()
        const cross = along.mul(2).add(across.mul(1.25)).sub(folds.mul(1.4)).add(height.mul(0.1))
        const bend = cos(cross.mul(TAU)).toVar()
        const pitch = along.add(across.mul(2.1)).add(bend.mul(kit.u.detail.mul(0.22).add(0.49)))
        const curl = cos(pitch.add(rough.y.mul(0.14)).mul(TAU)).mul(0.5).add(0.5)
        const visible = kit.visible(kit.u.outer.sub(kit.u.inner).mul(0.32), place)
        const crest = mix(0.53, curl, visible).toVar()
        const arm = kit.arm(place, bend.mul(0.31))
        const { clear, wake } = kit.lanes(place)
        const dust = clear.toVar()
        const spark = wake.toVar()
        const taper = float(1.0).sub(smoothstep(0.83, 1.0, across.add(bend.mul(0.06))))
        const ribbon = smoothstep(0.14, 0.59, crest.add(arm.sub(0.5).mul(0.45)))
        const packed = clamp(kit.u.density.mul(1.75).add(0.13), 0.0, 1.0)
        return {
            solid: ribbon.mul(packed).mul(taper).mul(dust).add(spark.mul(0.8)),
            dark: () => float(0.96).sub(smoothstep(0.50, 0.93, crest.sub(bend.mul(0.11))).mul(0.86)),
            hot: () => smoothstep(0.84, 0.99, crest).mul(dust).mul(0.09).add(spark.mul(0.35)),
        }
    },
})
