import { If, abs, atan, cos, dot, float, max, min, sin, smoothstep, sqrt, uint, uniform, vec3 } from 'three/tsl'
import { createRng } from '../../../rng'
import type { NF, NV3, UF } from '../../common'
import { SLOTS } from '../../star/spec'
import { solidNoise } from '../../star/noise'
import { ease, mix as blend } from '../../star/prominences/growth'
import type { NovaLook } from '../contract'
import { stepped } from '../paint'

const slots = (...names: readonly typeof SLOTS[number][]) => names.map((name) => SLOTS.indexOf(name))
const COOL = slots('White-hot', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein', 'Spot core')
// The heart's colors, from the donor
const WARM = slots('White-hot', 'Bright', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein')
const TAU = 2 * Math.PI
/* Nested cups, outermost first, which open toward both poles. `size`: a share of the shell's radius. `rim`: how far up the petals reach once open, as a share of the way to the pole. */
const WHORLS = [{ size: 1, rim: 0.46, more: 3 }, { size: 0.77, rim: 0.64, more: 1 }, { size: 0.54, rim: 0.82, more: 0 }] as const

const roll = (salt: number) => {
    const { next } = createRng(salt * 7919 + 17)
    return {
        petals: 5 + Math.floor(next() * 4),
        // How deep the creases cut
        ruffle: blend(0.24, 0.44, next()),
        // Radians off the orbit's axis
        lean: blend(-0.45, 0.45, next()),
        turns: WHORLS.map(() => next() * TAU),
    }
}

/* In shares of `reach` */
const shellAt = (age: number, star: number): number => {
    const late = age * age * 1.1 / (age + 0.1)
    return blend(star * 0.9, 0.97, 1 - (1 - late) ** 4.1)
}

export default {
    reach: 0.87,
    flash: (age) => ease(0, 0.15, age) * (1 - ease(0.22, 0.7, age)),
    shell: shellAt,
    edge: shellAt,
    paint: ({ at, rank }, { age, star, salt, pixels, turn, colors, donor }, front) => {
        let known = { salt: NaN, rolled: roll(0) }
        const rolled = () => {
            if (known.salt !== salt.value) known = { salt: salt.value, rolled: roll(salt.value) }
            return known.rolled
        }
        const live = (read: () => number): UF => uniform(0).onObjectUpdate(read) as UF
        const curve = (read: (age: number) => number): UF => live(() => read(age.value))

        const shell = curve((t) => shellAt(t, star.value))
        const glow = curve((t) => ease(0, 0.13, t) * 0.54 - ease(0.13, 0.34, t) * 0.36 - ease(0.35, 1, t) * 1.05 - ease(0.86, 1, t) * 0.85 - (1 - ease(0, 0.06, t)) * 1.7)
        // Holes that open in the petals' bodies as they thin
        const lace = curve((t) => ease(0.3, 0.75, t))
        const bud = curve((t) => 1 - ease(0.15, 0.4, t))
        const ruffle = live(() => rolled().ruffle)
        const [leanC, leanS] = [live(() => Math.cos(rolled().lean)), live(() => Math.sin(rolled().lean))]
        const fine = smoothstep(70.0, 130.0, pixels.mul(shell))

        // The nearest petal that covers this pixel: its skin's direction, its place under the rim, and its shape
        const skin = vec3(0.0).toVar()
        const depth = float(9.0).toVar()
        const lobe = float(0.0).toVar()
        const vein = float(0.0).toVar()
        const inner = float(0.0).toVar()
        const rim = float(0.0).toVar()
        const nearFirst = front ? [0, 1, 2] : [2, 1, 0]
        nearFirst.forEach((i) => {
            const { size, rim: open, more } = WHORLS[i]!
            const top = curve((t) => blend(1.02, open, ease(0, 0.32 + 0.1 * i, t)))
            const half = live(() => (rolled().petals + more) / 2)
            const turned = live(() => rolled().turns[i]!)
            const place = at.div(shell.mul(size)).toVar()
            const square = dot(place, place).toVar()
            If(depth.greaterThan(8.0).and(square.lessThan(1.0)), () => {
                const view = vec3(place, sqrt(square.oneMinus()).mul(front ? 1 : -1)).toVar()
                const [x, y, z] = turn.map((axis) => dot(view, axis)) as [NF, NF, NF]
                const way = vec3(x, y.mul(leanC).sub(z.mul(leanS)), y.mul(leanS).add(z.mul(leanC))).toVar()
                const across = atan(way.y, way.x.add(1e-5)).mul(half).add(turned).toVar()
                const round = sqrt(abs(cos(across))).toVar()
                const wavy = sin(way.x.mul(9.0).add(way.z.mul(5.0)).add(turned)).mul(sin(way.y.mul(8.0).sub(way.z.mul(6.0)))).mul(0.06)
                const gap = top.add(round.sub(1.0).mul(ruffle)).add(wavy).sub(abs(way.z)).div(0.34).toVar()
                If(gap.greaterThan(0.0), () => {
                    depth.assign(gap)
                    skin.assign(way)
                    lobe.assign(round)
                    vein.assign(across)
                    inner.assign(i)
                    rim.assign(square)
                })
            })
        })
        const folds = abs((solidNoise(skin.mul(3.4).add(vec3(inner.mul(5.0), 0.0, age.mul(0.8))) as NV3, uint(salt)) as NF).mul(2.0).sub(1.0)).toVar()
        const curl = lobe.mul(0.17).add(0.06).toVar()
        const lip = smoothstep(curl.mul(0.4), curl.add(0.12), depth).oneMinus()
        const body = smoothstep(0.5, 1.7, depth).oneMinus().mul(smoothstep(curl.mul(0.5), curl.add(0.3), depth)).mul(sin(vein.mul(8.0)).mul(0.09).mul(fine).add(0.8))
        const shade = max(lip.mul(lobe.mul(0.55).add(0.34)), body.mul(lobe.mul(0.7).add(0.3))).add(folds.sub(0.35).mul(0.5)).toVar()
        // Before the bud opens, only its seams show
        const seams = smoothstep(0.25, 0.9, lobe).mul(bud).mul(0.55)
        // Seen edge-on, the skin is deeper and glows
        const limb = smoothstep(0.7, 1.0, rim).mul(0.3)
        const petal = max(shade, seams.add(folds.mul(bud).mul(0.4))).add(limb).add(inner.mul(0.08)).sub(lace.mul(float(0.85).sub(shade).max(0.0)).mul(1.3)).sub(front ? 0.0 : 0.22)
        const heat = depth.lessThan(8.0).select(min(petal.add(glow), 1.0), -9.0)
        // The heart is the donor's gas, and some of it lines the petals around it
        const warm = inner.sub(shade.mul(0.9)).add(rank.mul(0.25)).greaterThan(0.72).toVar()
        return stepped(heat, rank, COOL.map((slot, i) => warm.select(donor[WARM[i]!]!, colors[slot]!)), 0.6)
    },
} satisfies NovaLook
