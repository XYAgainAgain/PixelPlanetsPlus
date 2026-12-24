import type { WornLooks } from './looks/spec'
import { SLOTS, deadColors } from './palettes'
import { REAL_DEAD_STARS } from './realStars'
import { settingsFor, type DeadSettings, type KindId, type PresetLayer } from './spec'

export interface Preset {
    readonly id: string
    readonly label: string
    readonly group: 'Real Stars' | 'Invented Stars'
    readonly settings: DeadSettings
    readonly real?: typeof REAL_DEAD_STARS[keyof typeof REAL_DEAD_STARS]
    readonly note: string
    readonly looks: Partial<WornLooks>
}
type Part = Partial<PresetLayer> & { readonly debris?: boolean, readonly looks: Partial<WornLooks> }
const real = (id: keyof typeof REAL_DEAD_STARS, label: string, kind: KindId, seed: number, { debris = false, looks, ...part }: Part): Preset => {
    const facts = REAL_DEAD_STARS[id]
    return { id, label, group: 'Real Stars', real: facts, note: facts.fact, looks, settings: settingsFor(seed, { kind, debris, preset: { ...part, kelvin: part.kelvin ?? facts.kelvin! } }) }
}
const invented = (label: string, note: string, kind: KindId, seed: number, { debris = false, kelvin = 10_000, looks, ...part }: Part): Preset =>
    ({ id: label, label, group: 'Invented Stars', note, looks, settings: settingsFor(seed, { kind, debris, preset: { ...part, kelvin } }) })

export const PRESETS: readonly Preset[] = [
    real('siriusB', 'Sirius B', 'whiteDwarf', 3, { looks: { ripples: 'pond', glow: 'halo' }, tilt: 10, tip: 12, knobs: { ripples: 0.55, crystal: 0, reach: 0.5, strength: 0.85 } }),
    real('vanMaanen', 'Van Maanen\'s Star', 'whiteDwarf', 8, { looks: { ripples: 'silk', crystal: 'kintsugi', glow: 'halo' }, debris: true, tilt: -14, tip: 16, knobs: { cover: 0.55, reach: 0.25 } }),
    real('lucy', 'Lucy (BPM 37093)', 'whiteDwarf', 21, { looks: { ripples: 'pond', crystal: 'cutGem', glow: 'sparkle' }, tilt: 12, tip: 18, knobs: { crystal: 1, ripples: 0.5, reach: 0.45, contrast: 0.9 } }),
    real('janus', 'Janus', 'whiteDwarf', 5, { looks: { ripples: 'silk', glow: 'sparkle' }, tilt: 8, tip: 6, pivot: 20, knobs: { twoFaced: 0.5, crystal: 0, rotation: 4 } }),
    real('calvera', 'Calvera', 'neutronStar', 12, { looks: { neutron: 'caps', glow: 'sparkle' }, tilt: -18, tip: 14, knobs: { cover: 0.5, rotation: 6 } }),
    real('rxj1856', 'RX J1856', 'neutronStar', 7, { looks: { neutron: 'liquid', glow: 'halo' }, tilt: 15, tip: -10, knobs: { cover: 0.2, contrast: 0.6, reach: 0.55 } }),
    // kT 0.62 keV, Younes et al. 2017
    real('sgr1806', 'SGR 1806-20', 'magnetar', 9, { looks: { crust: 'lightning', glow: 'sparkle' }, kelvin: 7_200_000, tilt: -12, tip: 18, knobs: { field: 0.9, tangle: 0.8, cracks: 0.8, quakes: 0.6 } }),

    invented('Wedding Band', 'She said yes. They\'ve been together 2 billion years!', 'whiteDwarf', 33, { looks: { ripples: 'silk', crystal: 'kintsugi', glow: 'sparkle' }, kelvin: 5200, debris: true, tilt: 16, tip: 20, knobs: { crystal: 1, cover: 0, ripples: 0.3, contrast: 1.1 } }),
    invented('Black & White Cookie', 'Incapable of being dunked in milk. A true tragedy.', 'whiteDwarf', 14, { looks: { ripples: 'silk', glow: 'halo' },
        kelvin: 9000, colors: deadColors(9000, 'whiteDwarf', 'vivid', 0).map((color, i) => (SLOTS[i] === 'Second face' ? '#7a4526' : color)), tilt: 0, tip: 0, pivot: 0,
        knobs: { twoFaced: 0.5, ripples: 0.2, crystal: 0, rotation: 1 },
    }),
    invented('Pool Light', 'Diving inadvisable.', 'whiteDwarf', 18, { looks: { ripples: 'bells', glow: 'halo' }, kelvin: 90_000, tilt: 6, tip: 24, knobs: { ripples: 1, scale: 1.3, contrast: 1, reach: 0.9 } }),
    invented('Hairball', 'The universe has been trying to cough this one up since the Pleistocene.', 'magnetar', 45, { looks: { crust: 'magma', glow: 'halo' }, kelvin: 3_000_000, tilt: 22, tip: 16, knobs: { field: 1, tangle: 1, cracks: 0.4, reach: 0.6 } }),
    invented('Cracked Phone Screen', 'We\'re sorry it\'s round and has tentacles but the cosmos are notoriously vast and mysterious.', 'magnetar', 52, { looks: { crust: 'plates', glow: 'sparkle' }, kelvin: 1_300_000, tilt: -10, tip: 20, knobs: { size: 0.6, cracks: 1, field: 0.25, tangle: 0.2, quakes: 0.7 } }),
]
