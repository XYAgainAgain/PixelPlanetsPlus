import { remembered } from '../star/choice'
import { looksFor, type WornLooks } from './looks/spec'
import { PRESETS } from './presets'
import { KINDS, KNOB_IDS, resolveDead, rollDead, settingsFor, type ColorMode, type DeadKnobs, type DeadSettings, type Debris, type KindChoice, type KnobId } from './spec'

export const PRESET_IDS = PRESETS.map(({ id }) => id)
export type HeldId = Exclude<KnobId, 'scale' | 'detail' | 'cover'>
export const HELD_IDS = KNOB_IDS.filter((id): id is HeldId => id !== 'scale' && id !== 'detail' && id !== 'cover')

/* A null, or 'seeded', follows the preset, then the seed and kind */
export interface DeadChoice {
    readonly preset: string | null
    readonly kind: KindChoice
    readonly kelvin: number | null
    readonly color: ColorMode
    readonly trueColor: boolean
    readonly looks: Partial<WornLooks>
    readonly held: Partial<Pick<DeadKnobs, HeldId>>
    readonly pinned?: readonly string[]
}
/* Whether the worn rings leave debris; absent, the seed or the preset decides */
export type RingedChoice = DeadChoice & { readonly debris?: boolean }

export const SEEDED_DEAD: DeadChoice = { preset: null, kind: 'seeded', kelvin: null, color: 'seeded', trueColor: false, looks: {}, held: {} }

const presetOf = ({ preset }: Pick<DeadChoice, 'preset'>) => PRESETS.find(({ id }) => id === preset)
const kindOf = (choice: Pick<DeadChoice, 'preset' | 'kind'>): KindChoice => choice.kind === 'seeded' ? presetOf(choice)?.settings.kind ?? 'seeded' : choice.kind
export const debrisOf = (seed: number, choice: DeadChoice): Debris | null => {
    const { kind, debris } = rollDead(seed, kindOf(choice))
    const worn = presetOf(choice)?.settings
    return !worn ? debris : worn.debris && kind === 'whiteDwarf' ? 'disk' : null
}
export const deadSettings = (seed: number, choice: RingedChoice): DeadSettings => {
    const { kelvin, color, trueColor, held, debris = debrisOf(seed, choice) !== null } = choice
    return settingsFor(seed, { kind: kindOf(choice), kelvin, color, trueColor, held, debris, preset: presetOf(choice)?.settings.preset ?? null })
}
export const kelvinRange = (seed: number, choice: Pick<DeadChoice, 'preset' | 'kind'>): readonly [number, number, number] => [...KINDS[rollDead(seed, kindOf(choice)).kind].kelvin, 1]
export const wornLooks = (seed: number, choice: DeadChoice): WornLooks => looksFor(seed, choice.looks, presetOf(choice)?.looks)

const rest = remembered((seed: number, choice: RingedChoice) => resolveDead(deadSettings(seed, choice)))
export const deadOf = (seed: number, choice: RingedChoice = SEEDED_DEAD) => rest(seed, choice)
