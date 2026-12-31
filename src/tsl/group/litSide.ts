import { Vector3, Vector4 } from 'three/webgpu'
import { dot, float, floor, int, max, min, pow, select, smoothstep, step, uniform, uniformArray } from 'three/tsl'
import { toHex, toLch, type Lch } from '../oklch'
import type { NF } from '../common'
import type { Lit } from '../star/uniforms'
import { createImpactUniforms, struck } from './impact'

// The longest ramp a star paints with, and each tint's share of the partner's hue
const RAMP = 16
const TINTS = [0.2, 0.42] as const

// Degrees
const GOLD = 80
const between = (from: number, to: number): number => ((to - from + 540) % 360) - 180
/* A far hue goes by way of pale gold and white to the partner's, so it never meets pink or green */
const tinted = (color: string, partner: Lch, share: number): string => {
    const [light, chroma, hue] = toLch(color)
    const strong = Math.min(1, partner[1] / 0.1)
    const turn = between(hue, partner[2])
    const apart = Math.min(1, Math.max(0, (Math.abs(turn) - 35) / 45)) * strong
    const pale = Math.min(1, share * 2) * apart
    const toGold = Math.abs(between(hue, GOLD)) < 90 ? between(hue, GOLD) * pale : 0
    const near = share * (1 - apart) + Math.max(0, share * 2 - 1) * apart
    return toHex([
        light + Math.max(0, partner[0] - light) * share * 0.3 * (1 - apart) + (0.985 - light) * pale * 0.72,
        (chroma + Math.max(0, partner[1] - chroma) / 2 * (1 - apart)) * (1 - pale * 0.62),
        (hue + toGold + turn * near * strong + 360) % 360,
    ])
}
const rgb = (hex: string): readonly [number, number, number] => {
    const value = parseInt(hex.slice(1), 16)
    return [(value >> 16) / 255, (value >> 8 & 255) / 255, (value & 255) / 255]
}

/* The side that a partner lights only gains heat, so the surface keeps its pattern. `facing` is 1 under the partner and −1 on the far side. */
const dayside = (facing: NF, rank: NF, heat: NF, power: NF): { readonly heat: NF, readonly tint: NF } => {
    // The partner is wide, so its light reaches past the quarter turn
    const slant = max(facing.add(0.14).div(1.14), 0.0).toVar()
    const day = slant.mul(float(1.5).sub(slant.mul(0.5))).mul(0.32)
    // Beats the edge shade when the partner stands beside the star
    const noon = pow(slant, 5.0).mul(0.14)
    // The surface darkens high ranks too, so the two dithers agree
    const dusk = slant.mul(slant.oneMinus()).mul(float(0.5).sub(rank)).mul(0.2)
    // Lifts weak light the most, so twins and wide pairs show it
    const lamp = pow(power, 0.7).toVar()
    const added = day.add(noon).add(dusk).mul(lamp).toVar()
    // The hottest palette step starts at 6/7
    const white = step(rank.mul(0.07).add(0.81), heat.add(added))
    const hue = smoothstep(0.15, 1.0, facing).mul(min(lamp.mul(1.8), 1.0))
    return { heat: added, tint: floor(hue.mul(1.4).add(0.98).sub(rank)).clamp(0.0, 2.0).mul(white) }
}

export type LitSide = ReturnType<typeof createLitSide>
export const createLitSide = () => {
    // `toward`: unit direction to the brightest partner, in the star's frame. `power`: 0–1, from its light and distance.
    const u = { toward: uniform(new Vector3(0, 0, 1)), power: uniform(0) }
    // `from`: unit direction to a nova beside this star, in the star's frame
    const impact = { ...createImpactUniforms(), from: uniform(new Vector3(0, 0, 1)) }
    const tones = uniformArray<'vec4'>(Array.from({ length: RAMP * TINTS.length }, () => new Vector4(1, 1, 1, 1)), 'vec4')
    const lit: Lit = {
        read: (at, rank, heat) => {
            const added = dayside(dot(at, u.toward).toVar(), rank, heat.toVar(), u.power)
            const hit = struck(at, rank, impact.from, impact)
            return { heat: added.heat.add(hit.heat), tint: max(added.tint, hit.tint).toVar() }
        },
        paint: (plain, step, tint) => select(tint.lessThan(0.5), plain, tones.element(int(step.add(tint.sub(1.0).max(0.0).mul(RAMP))))),
    }
    let painted: readonly unknown[] = []
    return {
        lit, u, impact,
        /* `colors` is compared by identity; `ramp` turns it into the surface's steps */
        paint: <T>(colors: T, ramp: (colors: T) => readonly string[], partner: string): void => {
            if (painted[0] === colors && painted[1] === partner) return
            painted = [colors, partner]
            const other = toLch(partner)
            TINTS.forEach((share, level) => { ramp(colors).forEach((color, i) => { (tones.array![level * RAMP + i] as Vector4).set(...rgb(tinted(color, other, share)), 1) }) })
        },
    }
}
