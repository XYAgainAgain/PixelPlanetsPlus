import { createRng, deriveSeed } from '../rng'
import { toHex, toLch } from './oklch'
import { floraOf } from './planets/fungalSpec'
import type { PlanetKnobs } from './settings'
import type { PlanetTypeId } from './values'

export const MAX_VENTS = 8
const ODDS: Readonly<Partial<Record<PlanetTypeId, number>>> = { lavaWorld: 0.75, fungal: 0.7 }
export const ASH_LIMITS = { amount: [0, 1], count: [1, MAX_VENTS], height: [0.05, 0.30] } as const
export const ASH_KEYS = ['on', 'amount', 'count', 'height', 'hidden'] as const
export const ASH_SLIDERS = ['amount', 'count', 'height'] as const

/* Null on a type with neither vents nor spore clouds, which share these settings */
export const ashName = (type: PlanetTypeId): string | null =>
    type === 'lavaWorld' ? 'Ash & Smoke' : type === 'fungal' ? 'Spore Clouds' : null

/* A cloud needs a cap to come from */
export const canPuff = (type: PlanetTypeId, seed: number, knobs?: Pick<PlanetKnobs, 'flora'>): boolean =>
    ashName(type) !== null && (type !== 'fungal' || floraOf(seed, knobs).caps > 0)

export interface AshSettings {
    readonly on: boolean
    readonly amount: number
    readonly count: number
    readonly height: number
    readonly hidden: boolean
}

export const DEFAULT_ASH: AshSettings = { on: false, amount: 0.88, count: 7, height: 0.20, hidden: false }

export const seededAsh = (type: PlanetTypeId, seed: number): AshSettings => {
    const odds = ODDS[type]
    if (odds === undefined) return DEFAULT_ASH
    const { next } = createRng(deriveSeed(seed, 93))
    if (type === 'fungal') return {
        on: next() < odds,
        amount: (60 + Math.floor(next() * 41)) / 100,
        count: 4 + Math.floor(next() * 5),
        height: (10 + Math.floor(next() * 13)) / 100,
        hidden: false,
    }
    return {
        on: next() < odds,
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
