import { createRng, deriveSeed } from '../rng'
import { toHex, toLch } from './oklch'
import type { PlanetTypeId } from './values'

export const MAX_VENTS = 8
export const ASH_ODDS = 0.75
export const ASH_LIMITS = { amount: [0, 1], count: [1, MAX_VENTS], height: [0.05, 0.30] } as const
export const ASH_KEYS = ['on', 'amount', 'count', 'height', 'hidden'] as const
export const ASH_SLIDERS = ['amount', 'count', 'height'] as const

export interface AshSettings {
    readonly on: boolean
    readonly amount: number
    readonly count: number
    readonly height: number
    readonly hidden: boolean
}

export const DEFAULT_ASH: AshSettings = { on: false, amount: 0.88, count: 7, height: 0.20, hidden: false }

export const seededAsh = (type: PlanetTypeId, seed: number): AshSettings => {
    if (type !== 'lavaWorld') return DEFAULT_ASH
    const { next } = createRng(deriveSeed(seed, 93))
    return {
        on: next() < ASH_ODDS,
        amount: (54 + Math.floor(next() * 47)) / 100,
        count: 3 + Math.floor(next() * 6),
        height: (12 + Math.floor(next() * 15)) / 100,
        hidden: false,
    }
}

export const ashOverrides = (ash: Partial<AshSettings>, base: AshSettings): Partial<AshSettings> | undefined => {
    const changed = ASH_KEYS.filter((key) => ash[key] !== undefined && ash[key] !== base[key])
    return changed.length ? Object.fromEntries(changed.map((key) => [key, ash[key]])) : undefined
}

export const ashColorsFor = (land: string, shade: string, lava: string): readonly [string, string, string] => {
    const [, landChroma, landHue] = toLch(land)
    const [, shadeChroma, shadeHue] = toLch(shade)
    const [, lavaChroma, lavaHue] = toLch(lava)
    return [
        toHex([0.53, Math.min(0.025, landChroma * 0.22), landHue]),
        toHex([0.28, Math.min(0.032, shadeChroma * 0.4), shadeHue]),
        toHex([0.50, Math.min(0.12, lavaChroma * 0.62), lavaHue]),
    ]
}
