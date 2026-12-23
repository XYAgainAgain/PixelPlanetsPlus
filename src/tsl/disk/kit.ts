/* Noise goes only in `grain`, once a pixel. `matter` runs up to twice: skip work there with one outer If, never several small ones. */
import { abs, clamp, cos, float, floor, fract, max, min, smoothstep, uniform, vec2, vec4 } from 'three/tsl'
import { Vector2, Vector4, type Node } from 'three/webgpu'
import type { NF, NV2 } from '../common'
import { createField, createFieldUniforms } from './noise'
import { WAVES } from './spec'

const TAU = 2 * Math.PI
type NV4 = Node<'vec4'>

/* Lengths are host radii, with the host's surface at 1 */
export interface Place {
    readonly radius: NF
    // 0–1. The disk moves toward a rising turn whichever way it spins.
    readonly turn: NF
    // 0 at the inner rim, 1 at the outer
    readonly across: NF
    // ln(radius / inner)
    readonly folds: NF
    // −1 to 1 through the flare
    readonly height: NF
    // Above the midplane
    readonly lift: NF
    // Host radii that one art pixel covers. Fade a pattern out as its cells shrink toward this.
    readonly blur: NF
}
export interface Matter {
    // 0 is empty and 1 a wall, looking straight through the full height
    readonly solid: NF
    // 0 is bright, 1 is dark, and 0.5 leaves the light as it is
    readonly dark: () => NF
    readonly hot?: () => NF
}
export interface Look {
    readonly grain: (place: Place) => NV2
    readonly matter: (place: Place, grain: NV2) => Matter
}
export type DiskLook = (kit: DiskKit) => Look

export const createDiskUniforms = () => ({
    ...createFieldUniforms(),
    density: uniform(0.6),
    detail: uniform(0.5),
    gaps: uniform(0.5),
    arms: uniform(3),
    outer: uniform(3.4),
    // Host radii per art pixel
    texel: uniform(0.016),
    armPhase: uniform(0),
    waves: uniform(new Vector4()),
    // Lanes and planets 0–3, then the fifth. Sharpness is 1 / half-width, and an absent planet is FAR folds away.
    laneRadii: uniform(new Vector4()),
    laneSharpness: uniform(new Vector4()),
    fifthLane: uniform(new Vector2()),
    babyFolds: uniform(new Vector4()),
    babyTurns: uniform(new Vector4()),
    // x: folds, y: turn
    fifthBaby: uniform(new Vector2()),
})
export type DiskUniforms = ReturnType<typeof createDiskUniforms>

/* Every moving pattern must come from these, which close the loop */
export const createKit = (u: DiskUniforms) => {
    /* Constant along a spiral arm */
    const wound = ({ turn, folds }: Place): NF => turn.add(u.winding.mul(folds))
    return {
        u,
        wound,
        field: (place: Place) => createField(u, place.turn),
        /* Seeded waves, 0–1, at about a fifth of a `field` noise's cost */
        streaks: (place: Place): NV2 => {
            const at = wound(place).toVar()
            const long = cos(vec2(at.mul(WAVES[0]).add(place.folds.mul(1.1)), at.mul(WAVES[1]).sub(place.folds.mul(1.7))).add(u.waves.xy).mul(TAU)).toVar()
            const fine = cos(vec2(at.mul(WAVES[2]).add(place.folds.mul(2.6)), at.mul(WAVES[3]).add(place.folds.mul(3.4))).add(u.waves.zw).mul(TAU).add(long.yx.mul(1.9)))
            return long.mul(0.22).add(fine.mul(0.28)).add(0.5)
        },
        /* 1 on a crest, 0 midway, and 0.5 everywhere at Arms 0. `push` is in arm spacings. */
        arm: (place: Place, push: NF | number = 0): NF => {
            const wave = fract(wound(place).mul(u.arms).sub(u.armPhase).add(push))
            return cos(wave.mul(TAU)).mul(0.5).mul(min(u.arms, 1.0)).add(0.5)
        },
        /* clear: 0 in a gap, 1 outside. wake: 0–1 on each planet's spiral. Call it once: both share their reads. */
        lanes: ({ radius, turn, folds, across, blur }: Place, ragged: NF | number = 0): { clear: NF, wake: NF } => {
            // No branch: an absent lane is too far away to matter
            const off4 = abs(vec4(radius).sub(u.laneRadii)).mul(u.laneSharpness).toVar()
            const nearest = min(min(min(off4.x, off4.y), min(off4.z, off4.w)), abs(radius.sub(u.fifthLane.x)).mul(u.fifthLane.y))
            const wakeOf = <T extends NV4 | NF>(stretch: T, ahead: NoInfer<T>): T => {
                const wide = max(abs(stretch as NF).mul(0.3).add(0.03), blur)
                const aside = abs(fract(turn.sub(ahead as NF).add((stretch as NF).mul(1.3)).add(0.5)).sub(0.5)).mul(radius.mul(TAU * 0.12))
                const fade = max(float(1.0).sub((stretch as NF).mul(stretch as NF).mul(7.0)), 0.0).toVar()
                return clamp(wide.sub(aside).mul(16.0), 0.0, 1.0).mul(fade).mul(fade) as T
            }
            const wake4 = wakeOf<NV4>(vec4(folds).sub(u.babyFolds).toVar(), u.babyTurns).toVar()
            const wake = max(max(max(wake4.x, wake4.y), max(wake4.z, wake4.w)), wakeOf<NF>(folds.sub(u.fifthBaby.x).toVar(), u.fifthBaby.y))
            return { clear: smoothstep(0.6, 1.15, nearest.add(ragged)), wake: wake.mul(float(1.0).sub(smoothstep(0.75, 0.95, across))) }
        },
        /* Add this, in parts, to the phase of a pattern with `parts` equal parts around the disk, and it closes the loop */
        moved: (parts: number, rate: NF = u.turns): NF => fract(floor(rate.mul(parts).add(0.5)).mul(u.phase)).negate(),
        visible: (cell: NF, { blur }: Place): NF => clamp(cell.div(blur).sub(0.6).mul(1.2), 0.0, 1.0),
    }
}
export type DiskKit = ReturnType<typeof createKit>
export type { NF, NV2 }
