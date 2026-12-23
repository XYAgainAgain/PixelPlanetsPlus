import { lookByKind, type LookId } from './looks/spec'
import type { StarColors } from './palettes'
import { PRESETS } from './presets'
import { KINDS, KNOB_IDS, resolveStar, rollStar, settingsFor, type ColorMode, type CoronaStyle, type KindChoice, type KnobId, type Star, type StarKnobs, type StarSettings } from './spec'

export const PRESET_IDS = PRESETS.map(({ id }) => id)
type SharedId = 'scale' | 'detail' | 'cover'
export type HeldId = Exclude<KnobId, SharedId>
export const HELD_IDS = KNOB_IDS.filter((id): id is HeldId => id !== 'scale' && id !== 'detail' && id !== 'cover')

/* A null, or 'seeded', follows the preset, then the seed and class */
export interface StarChoice {
    readonly preset: string | null
    readonly kind: KindChoice
    readonly kelvin: number | null
    readonly luminosity: number | null
    readonly color: ColorMode
    readonly trueColor: boolean
    readonly look: LookId | null
    readonly second: LookId | null
    readonly mix: number
    readonly corona: CoronaStyle | null
    readonly held: Partial<Pick<StarKnobs, HeldId>>
}

export const SEEDED_STAR: StarChoice = {
    preset: null, kind: 'seeded', kelvin: null, luminosity: null, color: 'seeded', trueColor: false,
    look: null, second: null, mix: 0, corona: null, held: {},
}
export const isSeededStar = ({ held, ...rest }: StarChoice): boolean =>
    !Object.keys(held).length && (Object.keys(rest) as (keyof typeof rest)[]).every((key) => rest[key] === SEEDED_STAR[key])

export const settingsOf = (seed: number, { preset, kind, kelvin, luminosity, color, trueColor, corona, held }: StarChoice): StarSettings => {
    const worn = PRESETS.find(({ id }) => id === preset)?.settings
    return settingsFor(seed, { kind: kind === 'seeded' ? worn?.kind ?? kind : kind, kelvin, luminosity, color, trueColor, corona, held, preset: worn?.preset ?? null })
}

/* [min, max, step] */
export const kelvinRange = (seed: number, { preset, kind }: Pick<StarChoice, 'preset' | 'kind'>): readonly [number, number, number] =>
    [...KINDS[rollStar(seed, settingsOf(seed, { ...SEEDED_STAR, preset, kind }).kind).kind].kelvin, 1]

export const lookOf = ({ preset, look, second, mix }: StarChoice, star: Star) => {
    const worn = PRESETS.find(({ id }) => id === preset)?.look
    return { first: look ?? worn?.first ?? lookByKind(star), second: second ?? worn?.second ?? null, mix: second ? mix : worn?.mix ?? 0 }
}

const REMEMBERED = 8
const recent: { readonly seed: number, readonly choice: StarChoice, readonly star: Star }[] = []
/* Scale, Detail, and Cover sit at their standing values. Cached, because every draw asks. */
export const starOf = (seed: number, choice: StarChoice = SEEDED_STAR): Star => {
    const known = recent.find((each) => each.seed === seed && each.choice === choice)
    if (known) return known.star
    const star = resolveStar(settingsOf(seed, choice))
    recent.unshift({ seed, choice, star })
    recent.length = Math.min(recent.length, REMEMBERED)
    return star
}

export const wrapDegrees = (degrees: number): number => ((degrees % 360) + 360) % 360
export interface StandingStar extends Pick<StarKnobs, SharedId> {
    // Degrees, 0–360 except tip; pivot runs against resolveStar's
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
    readonly colors: StarColors
}
export const standingStar = (seed: number, choice: StarChoice): StandingStar => {
    const { standing: { scale, detail, cover }, tilt, tip, pivot, colors } = starOf(seed, choice)
    return { scale, detail, cover, tilt: wrapDegrees(tilt), tip, pivot: wrapDegrees(-pivot), colors }
}
