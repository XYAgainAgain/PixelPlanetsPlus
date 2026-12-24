import { deriveSeed } from '../../../rng'
import type { KindId } from '../spec'

/* Links store an id's place, so new looks go at the end */
export const LOOKS = {
    ripples: { bells: 'Bells', pond: 'Pond', silk: 'Silk' },
    crystal: { cutGem: 'Cut Gem', kintsugi: 'Kintsugi' },
    neutron: { caps: 'Oval and Crescent', liquid: 'Liquid Metal' },
    crust: { lightning: 'Lightning', magma: 'Magma', plates: 'Plates' },
    glow: { halo: 'Halo', sparkle: 'Sparkle' },
} as const satisfies Record<string, Readonly<Record<string, string>>>
export type LookPart = keyof typeof LOOKS
export type LookId<Part extends LookPart = LookPart> = Part extends LookPart ? keyof typeof LOOKS[Part] : never
export type WornLooks = { readonly [Part in LookPart]: LookId<Part> }
// null fits every kind
export const PART_KINDS: Readonly<Record<LookPart, KindId | null>> = { ripples: 'whiteDwarf', crystal: 'whiteDwarf', neutron: 'neutronStar', crust: 'magnetar', glow: null }
export const LOOK_PARTS = Object.keys(LOOKS) as LookPart[]
export const LOOK_IDS = Object.fromEntries(LOOK_PARTS.map((part) => [part, Object.keys(LOOKS[part])])) as unknown as { readonly [Part in LookPart]: readonly LookId<Part>[] }

/* Only the seed picks an unchosen look, so Temperature never swaps one */
export const looksFor = (seed: number, ...chosen: readonly (Partial<WornLooks> | undefined)[]): WornLooks => Object.fromEntries(LOOK_PARTS.map((part, i) => {
    const ids: readonly LookId[] = LOOK_IDS[part]
    return [part, chosen.map((each) => each?.[part]).find((id) => id !== undefined) ?? ids[deriveSeed(seed, 190 + i) % ids.length]!]
})) as unknown as WornLooks
