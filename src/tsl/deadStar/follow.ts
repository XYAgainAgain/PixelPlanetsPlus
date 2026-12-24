import { pinsOf, snap, type StarLocks } from '../star/follow'
import { HELD_IDS, deadOf, kelvinRange, wornLooks, type DeadChoice, type HeldId } from './choice'
import { LOOK_PARTS, PART_KINDS, type WornLooks } from './looks/spec'
import { KNOBS } from './spec'

/* Mirrors keepLocks in ../star/follow.ts */
export const keepLocks = (from: { readonly seed: number, readonly choice: DeadChoice }, seed: number, next: DeadChoice, locked: StarLocks): DeadChoice => {
    const was = from.choice
    const shown = deadOf(from.seed, was)
    let kept = next
    if (locked('star')) {
        const { preset, kelvin, color, trueColor } = was
        kept = { ...kept, preset, kind: preset === null && seed !== from.seed ? shown.kind : was.kind, kelvin, color, trueColor }
    }
    const [coolest, hottest] = kelvinRange(seed, kept)
    if (kept.kelvin !== null && (kept.kelvin < coolest || kept.kelvin > hottest)) kept = { ...kept, kelvin: null }
    if (locked('star') && deadOf(seed, kept).kelvin !== shown.kelvin) kept = { ...kept, kelvin: shown.kelvin }

    const worn = wornLooks(from.seed, was)
    const looks = Object.fromEntries(LOOK_PARTS.flatMap((part) => {
        const card = locked(part === 'glow' ? 'corona' : 'surface')
        const picked = (card ? was : kept).looks[part]
        const now = wornLooks(seed, { ...kept, looks: { [part]: picked } })[part]
        const look = card && (PART_KINDS[part] ?? shown.kind) === shown.kind && now !== worn[part] ? worn[part] : picked
        return look === undefined ? [] : [[part, look]]
    })) as Partial<WornLooks>

    const now = deadOf(seed, kept)
    // What the new kind hides is held too, for the way back
    const isLost = (id: HeldId): boolean => KNOBS[id].kinds[now.kind] === undefined || now.knobs[id] !== shown.knobs[id]
    const hand = Object.fromEntries(Object.entries(was.held).filter(([id]) => locked(KNOBS[id as HeldId].card)))
    const fresh = HELD_IDS.filter((id) => locked(KNOBS[id].card) && KNOBS[id].kinds[shown.kind] !== undefined && isLost(id))
    const held = { ...kept.held, ...hand, ...Object.fromEntries(fresh.map((id) => [id, snap(shown.knobs[id], KNOBS[id].range)])) }
    const { pinned: _, ...rest } = kept
    return { ...rest, looks, held, ...pinsOf(was, held, fresh) }
}
