import { lookByKind, type LookId } from './looks/spec'
import { PRESETS } from './presets'
import { KINDS, KNOB_IDS, calmed, resolveStar, rollStar, settingsFor, type ColorMode, type CoronaStyle, type KindChoice, type KnobId, type SharedLoop, type Star, type StarKnobs, type StarSettings } from './spec'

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
    // Held by a lock, not by hand, so reduced motion calms them; links and recipes drop the list
    readonly pinned?: readonly string[]
}

export const SEEDED_STAR: StarChoice = {
    preset: null, kind: 'seeded', kelvin: null, luminosity: null, color: 'seeded', trueColor: false,
    look: null, second: null, mix: 0, corona: null, held: {},
}

export const settingsOf = (seed: number, { preset, kind, kelvin, luminosity, color, trueColor, corona, held }: StarChoice): StarSettings => {
    const worn = PRESETS.find(({ id }) => id === preset)?.settings
    return settingsFor(seed, { kind: kind === 'seeded' ? worn?.kind ?? kind : kind, kelvin, luminosity, color, trueColor, corona, held, preset: worn?.preset ?? null })
}

export const heldUnder = <H extends object>({ held, pinned = [] }: { readonly held: H, readonly pinned?: readonly string[] }, calm: boolean): H =>
    calm && pinned.length ? Object.fromEntries(Object.entries(held).map(([id, value]) => [id, pinned.includes(id) ? calmed(id, value) : value])) as H : held

/* [min, max, step] */
export const kelvinRange = (seed: number, { preset, kind }: Pick<StarChoice, 'preset' | 'kind'>): readonly [number, number, number] =>
    [...KINDS[rollStar(seed, settingsOf(seed, { ...SEEDED_STAR, preset, kind }).kind).kind].kelvin, 1]

export const lookOf = ({ preset, look, second, mix }: StarChoice, star: Star) => {
    const worn = PRESETS.find(({ id }) => id === preset)?.look
    return { first: look ?? worn?.first ?? lookByKind(star), second: second ?? worn?.second ?? null, mix: second ? mix : worn?.mix ?? 0 }
}

/* A hand-set class drops the preset's name but keeps its other values */
export const namedPreset = <P extends { readonly id: string }>(presets: readonly P[], choice: Pick<StarChoice, 'preset' | 'kelvin'> & { readonly kind: string, readonly luminosity?: number | null }): P | null =>
    (choice.kind === 'seeded' && choice.kelvin === null && (choice.luminosity ?? null) === null && presets.find(({ id }) => id === choice.preset)) || null

const REMEMBERED = 8
/* Keeps the last few, because every draw asks. Choices compare by identity. */
export const remembered = <C, S>(make: (seed: number, choice: C) => S): ((seed: number, choice: C) => S) => {
    const recent: { readonly seed: number, readonly choice: C, readonly star: S }[] = []
    return (seed, choice) => {
        const known = recent.find((each) => each.seed === seed && each.choice === choice)
        if (known) return known.star
        const star = make(seed, choice)
        recent.unshift({ seed, choice, star })
        recent.length = Math.min(recent.length, REMEMBERED)
        return star
    }
}
const rest = remembered((seed: number, choice: StarChoice) => resolveStar(settingsOf(seed, choice)))
export const starOf = (seed: number, choice: StarChoice = SEEDED_STAR): Star => rest(seed, choice)

export const wrapDegrees = (degrees: number): number => ((degrees % 360) + 360) % 360
export interface AnyStar {
    readonly seed: number
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
    // Hex; the Star's slots come first
    readonly colors: readonly string[]
    readonly standing: Pick<StarKnobs, SharedId>
    readonly knobs: Pick<StarKnobs, 'rotation' | 'churn'> & SharedLoop
}
export interface StandingStar extends Pick<StarKnobs, SharedId> {
    // Degrees, 0–360 except tip; pivot runs against AnyStar's
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
    readonly colors: readonly string[]
}
export const standingFrom = ({ standing: { scale, detail, cover }, tilt, tip, pivot, colors }: AnyStar): StandingStar =>
    ({ scale, detail, cover, tilt: wrapDegrees(tilt), tip, pivot: wrapDegrees(-pivot), colors })
export const standingStar = (seed: number, choice: StarChoice): StandingStar => standingFrom(starOf(seed, choice))
