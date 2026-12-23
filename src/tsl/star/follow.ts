/* Free of three.js. */
import { hundredths } from '../settings'
import { HELD_IDS, kelvinRange, lookOf, starOf, type StandingStar, type StarChoice } from './choice'
import { KNOBS } from './spec'

export type StarCard = 'star' | 'surface' | 'corona' | 'motion' | 'pose'
export type StarLocks = (card: StarCard) => boolean

/* A null Cover follows the class */
export type SharedValues = Omit<StandingStar, 'cover' | 'colors'> & { readonly cover: number | null, readonly colors: readonly string[] }

/* After a class change, values the user neither moved nor locked follow the new class */
export const followStar = (before: StandingStar, after: StandingStar, values: SharedValues, locked: StarLocks): SharedValues => {
    // A whole turn is the same pose
    const follow = (key: 'scale' | 'detail' | 'tilt' | 'tip' | 'pivot', card: StarCard): number =>
        (values[key] - before[key]) % 360 === 0 && !locked(card) ? after[key] : values[key]
    const cover = hundredths(before.cover)
    return {
        scale: follow('scale', 'surface'), detail: follow('detail', 'surface'),
        cover: locked('surface') ? values.cover ?? cover : values.cover === cover ? null : values.cover,
        tilt: follow('tilt', 'pose'), tip: follow('tip', 'pose'), pivot: follow('pivot', 'pose'),
        colors: values.colors.map((hex, slot) => hex === before.colors[slot] && !locked('star') ? after.colors[slot]! : hex),
    }
}

type Range = readonly [number, number, number]
/* + 0 turns −0 into 0 */
export const snap = (value: number, [low, high, step]: Range): number =>
    Math.min(high, Math.max(low, Number((Math.round(value / step) * step).toFixed(3)))) + 0

/* A locked card keeps what it showed on `from`. A temperature the kind can't have is dropped. */
export const keepLocks = (from: { readonly seed: number, readonly choice: StarChoice }, seed: number, next: StarChoice, locked: StarLocks): StarChoice => {
    const was = from.choice
    const shown = starOf(from.seed, was)
    let kept = next
    if (locked('star')) {
        const { preset, kelvin, luminosity, color, trueColor } = was
        // Another seed rolls another kind
        const kind = preset === null && seed !== from.seed ? shown.kind : was.kind
        kept = { ...kept, preset, kind, kelvin, luminosity, color, trueColor }
    }
    const [coolest, hottest] = kelvinRange(seed, kept)
    if (kept.kelvin !== null && (kept.kelvin < coolest || kept.kelvin > hottest)) kept = { ...kept, kelvin: null }
    if (locked('star')) {
        const { kelvin, luminosity } = starOf(seed, kept)
        kept = { ...kept, ...(kelvin !== shown.kelvin && { kelvin: shown.kelvin }), ...(luminosity !== shown.luminosity && { luminosity: shown.luminosity }) }
    }
    if (locked('surface')) kept = { ...kept, look: was.look, second: was.second, mix: was.mix }
    if (locked('corona')) kept = { ...kept, corona: was.corona }

    // Holds only what would change, so an untouched card follows again once unlocked
    const now = starOf(seed, kept)
    const hold = <Id extends string>(ids: readonly Id[], held: Partial<Record<Id, number>>, old: Record<Id, number>, fresh: Record<Id, number>, ranges: Record<Id, { readonly range: Range }>) =>
        ({ ...held, ...Object.fromEntries(ids.filter((id) => fresh[id] !== old[id]).map((id) => [id, snap(old[id], ranges[id].range)])) })
    const first = lookOf(was, shown).first
    if (locked('surface') && lookOf(kept, now).first !== first) kept = { ...kept, look: first }
    if (locked('corona') && now.corona !== shown.corona) kept = { ...kept, corona: shown.corona }
    return { ...kept, held: hold(HELD_IDS.filter((id) => locked(KNOBS[id].group)), kept.held, shown.knobs, now.knobs, KNOBS) }
}
