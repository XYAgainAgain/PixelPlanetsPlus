/* Free of three.js, imports included, so the link codec can share it */
import type { ChoiceFields } from '../../share/fields'
import { loadHole } from '../blackHole/code'
import type { DeadChoice } from '../deadStar/choice'
import type { DiskLookId } from '../disk/spec'
import { EVERYONE, isDisk, type DiskRing, type HostBody, type RingSpec } from '../ring/spec'
import { isStarType, type PlanetKnobs, type StarTypeId } from '../settings'
import type { PlanetTypeId } from '../values'
import { standingFrom, type AnyStar, type StandingStar, type StarChoice } from './choice'
import type { StarLocks } from './follow'
import { STAR_MODEL } from './model'

export type AnyChoice = StarChoice | DeadChoice

/* Pivot runs against the slider's */
export interface Hand {
    readonly scale: number
    readonly detail: number
    readonly cover: number
    readonly tip: number
    readonly pivot: number
}

/* Methods, not properties, so that a family's narrower types fit in `models` */
export interface StarModel<S extends AnyStar = AnyStar, C extends AnyChoice = AnyChoice> {
    readonly seeded: C
    readonly presets: readonly { readonly id: string, readonly settings: { readonly seed: number } }[]
    // In palette order
    readonly slots: readonly string[]
    /* Palette slots that neither the star nor a worn Disk paints with */
    unused(star: S, disked: boolean): readonly number[]
    /* May add what the rings change, so write keptChoice to the knobs, never this */
    choiceOf(knobs: PlanetKnobs | undefined): C
    fields(to: ChoiceFields, seed: number, choice: C): C
    keepLocks(from: { readonly seed: number, readonly choice: C }, seed: number, next: C, locked: StarLocks): C
    /* With the shared knobs at their standing values; cached by the choice's identity */
    rest(seed: number, choice?: C): S
    resolve(seed: number, choice: C, hand: Hand, calm: boolean): S
    body(star: S, pixels: number): HostBody
    /* Solar radii, measured for a preset's real star */
    radius(star: S, choice: C): number
    /* Halves of Pixels from the center, without rings or a Disk; `shows` takes a layer's node */
    reach(star: S, pixels: number, shows?: (node: string) => boolean): number
    /* One at most */
    rings(seed: number, palette: readonly string[], choice?: C): readonly RingSpec[]
    /* Whether Add Ring gives the standing Disk, not a seeded ring */
    addsDisk(star: S): boolean
    disk(seed: number, choice?: C, look?: DiskLookId): DiskRing
}

const models: Partial<Record<StarTypeId, StarModel>> = { star: STAR_MODEL }
export const modelOf = (type: StarTypeId): StarModel => {
    const model = models[type]
    if (!model) throw new Error(`loadModel comes before a ${type}.`)
    return model
}
/* On demand, to keep the first download small; null when there is nothing to load */
export const loadModel = (type: PlanetTypeId): Promise<void> | null =>
    type === 'blackHole' ? loadHole() : type !== 'deadStar' || models[type] ? null : import('../deadStar/model').then(({ DEAD_MODEL }) => { models[type] = DEAD_MODEL })

export const CHOICE_KEYS = { star: 'star', deadStar: 'dead' } as const satisfies Record<StarTypeId, keyof PlanetKnobs>
export const keptChoice = (type: StarTypeId, knobs: PlanetKnobs): AnyChoice => knobs[CHOICE_KEYS[type]] ?? modelOf(type).seeded
export const isSeeded = (type: StarTypeId, choice: AnyChoice): boolean => {
    const held = choice as unknown as Readonly<Record<string, unknown>>
    return Object.entries(modelOf(type).seeded).every(([key, value]) => JSON.stringify(held[key]) === JSON.stringify(value))
}
export const choiceKnob = (type: PlanetTypeId, choice: AnyChoice | undefined): Partial<PlanetKnobs> | null =>
    isStarType(type) && choice && !isSeeded(type, choice) ? { [CHOICE_KEYS[type]]: choice } : null

export const standingOf = (type: StarTypeId, seed: number, choice?: AnyChoice): StandingStar => standingFrom(modelOf(type).rest(seed, choice))
/* Before any paint */
export const restingColors = ({ type, seed, choice }: { readonly type: StarTypeId, readonly seed: number, readonly choice?: AnyChoice | undefined }): readonly string[] => modelOf(type).rest(seed, choice).colors

/* The star's scene draws its Disk, so the ring system must not */
export const isBodysDisk = (type: PlanetTypeId, ring: RingSpec): ring is DiskRing => isStarType(type) && isDisk(ring) && ring.circles !== EVERYONE
