import type { Color } from '../palette'
import type { Opening } from '../tsl/group/stories'
import type { Body, System } from '../tsl/group/system'
import { groupFrame, groupRings, systemCode } from '../tsl/group/systems'
import { EVERYONE, isDisk, type RingSpec } from '../tsl/ring/spec'
import { isStarType, type PlanetKnobs, type StarTypeId } from '../tsl/settings'
import { parseHex } from '../ui/color'
import type { PlanetTypeId } from '../tsl/values'
import { wrapDegrees } from '../tsl/star/choice'
import { keptChoice, modelOf, restingColors, type AnyChoice } from '../tsl/star/family'
import { STAR_CARDS, type StarCard, type StarLocks } from '../tsl/star/follow'
import { SLOTS } from '../tsl/star/spec'
import { createStarMark, setupStarPicker } from './groupCards'
import { setupOrbitCards } from './orbitCards'
import type { RingPlace } from './ringCard'

export interface Pose { readonly tilt: number, readonly tip: number, readonly pivot: number }
export interface Staged {
    // null for a star that is alone from here on
    readonly system: System | null
    readonly first: Body
    // Hex, of the first star
    readonly colors: readonly string[]
    readonly rings: readonly RingSpec[]
    readonly pose: Pose
    // Old star IDs to new ones, for the stars that stay; absent while all keep theirs
    readonly letters?: ReadonlyMap<string, string>
    // By ID; absent, each star keeps its locks
    readonly locks?: ReadonlyMap<string, ReadonlySet<StarCard>>
    readonly selected?: string
}
interface CompanionsHost {
    readonly type: () => PlanetTypeId
    readonly seed: () => number
    readonly knobs: () => PlanetKnobs
    readonly pixels: () => number
    /* With the turn that edits left on each star, so none of them jumps */
    readonly cast: () => System
    // Hex, of the first star
    readonly palette: () => readonly string[]
    /* What a star shows, in the order of SLOTS */
    readonly colors: (id: string) => readonly Color[]
    /* The lone star's, or the whole orbit's */
    readonly pose: () => Pose
    readonly setPose: (change: Partial<Pose>, settled: boolean) => void
    // Degrees that a lone star has turned past its Pivot
    readonly spin: () => number
    /* Whether the worn rings are the ones that the seeds bring */
    readonly seeded: () => boolean
    /* Gives `to` back, with the marks of a hand that `from` has */
    readonly keepHands: (from: readonly RingSpec[], to: readonly RingSpec[]) => readonly RingSpec[]
    /* For a star that is alone */
    readonly unplaced: (rings: readonly RingSpec[]) => readonly RingSpec[]
    readonly locks: (id: string) => StarLocks
    readonly loaded: (type: StarTypeId) => boolean
    /* Once the code for these stars is here, unless another roll, type, or link comes first */
    readonly after: (types: readonly StarTypeId[], group: System | null, act: () => void) => void
    readonly restage: (next: Staged) => void
    readonly edit: (next: System, settled: boolean) => void
    readonly settle: () => void
    readonly burst: (id: string) => void
    readonly selected: () => string
    readonly pick: (id: string) => void
    readonly tabs: HTMLElement
    readonly stage: HTMLElement
    readonly stillMotion: MediaQueryList
    readonly add: HTMLButtonElement
}

const SURFACE = SLOTS.indexOf('Surface')
const TONES = (['Bright', 'Shade', 'Vein'] as const).map((slot) => SLOTS.indexOf(slot))
const typesIn = ({ bodies }: System): readonly StarTypeId[] => [...new Set(bodies.map(({ type }) => type))]

/* Everything on the Orbit tab that takes a group. It loads with the group's code. */
export const createCompanions = (list: HTMLElement, host: CompanionsHost) => {
    const groupUp = (): System => host.knobs().group!
    const worn = (): readonly RingSpec[] => host.knobs().rings ?? []
    const real = () => { const { group } = host.knobs(); return group ? systemCode().realOf(group) : null }

    /* The rings that the stars bring, or the worn ones where a hand touched them */
    const ringsFor = (seeded: boolean, system: System, rings = worn()): readonly RingSpec[] => seeded ? systemCode().standingRings(system) : host.keepHands(rings, systemCode().settleRings(system, rings))

    /* `make` runs again after a load, because edits go on meanwhile */
    const stage = (make: () => Staged, then: () => void = () => {}): void => {
        const next = make()
        let atOnce = true
        host.after(next.system ? typesIn(next.system) : [next.first.type], next.system, () => {
            if (!atOnce) return stage(make, then)
            host.restage(next)
            then()
        })
        atOnce = false
    }
    /* The same stars, or more, around the same first one unless `colors` say otherwise */
    const regrouped = (system: System, colors = host.palette()): Staged => ({ system, first: system.bodies[0]!, colors, rings: ringsFor(host.seeded(), system), pose: host.pose() })
    const join = (): void => {
        const type = host.type()
        if (!isStarType(type)) return
        stage(() => {
            const [seed, code] = [host.seed(), systemCode()]
            if (host.knobs().group) return regrouped(code.addThird(host.cast()))
            const { scale, detail, cover } = host.knobs()
            const choice = keptChoice(type, host.knobs())
            const { tilt, tip, pivot } = host.pose()
            const hand = code.handFrom({ type, seed, choice }, { scale, detail, cover, tilt, tip, pivot: wrapDegrees(Math.round(pivot + host.spin())) })
            const { system, pose } = code.pairUp({ type, seed, choice, ...(hand && { hand }) })
            // The companion gets none of the lone star's locks
            return { ...regrouped(system), pose: { tilt: wrapDegrees(pose.tilt), tip: pose.tip, pivot: wrapDegrees(-pose.pivot) }, letters: new Map([['a', 'a']]) }
        }, () => {
            stays.set(here(), 'hand')
            cards.focusLast()
        })
    }
    const remove = (id: string): void => {
        stage(() => {
            const [cast, seeded] = [host.cast(), host.seeded()]
            const left = systemCode().removeStar(cast, id)
            const { system, first, letters } = left
            const { type, seed, choice } = first
            const colors = first.id === cast.bodies[0]!.id ? host.palette() : first.colors ?? restingColors(first)
            const kept = systemCode().ringsAfter(worn(), letters)
            if (system) return { ...left, colors, rings: ringsFor(seeded, system, kept), pose: host.pose() }
            const rings = seeded ? modelOf(type).rings(seed, colors, choice) : host.keepHands(worn(), host.unplaced(kept))
            return { ...left, colors, rings, pose: systemCode().shownOf(first) }
        }, () => {
            if (host.knobs().group) return cards.focusLast()
            stays.delete(here())
            host.add.focus()
        })
    }
    const swap = (id: string, change: () => Partial<Pick<Body, 'type' | 'seed' | 'choice'>>): void => {
        stage(() => {
            const system = systemCode().replaceStar(host.cast(), id, change(), host.locks(id))
            return regrouped(system, system.bodies[0]!.id === id ? restingColors(system.bodies[0]!) : undefined)
        })
    }

    const isPicked = ({ id }: Body): boolean => systemCode().freshChoice(host.cast(), id).kind !== 'seeded'
    /* What the seed's star would lose with its group: a locked card, or a companion whose Kind a hand picked */
    const keeps = (): boolean => cards.locks.arrangement.locked() || groupUp().bodies.some((body, i) => STAR_CARDS.some(host.locks(body.id)) || (i > 0 && isPicked(body)))
    const here = (): string => `${host.type()} ${host.seed()}`
    // By type and seed, why its group stayed: a companion that a hand added stays from then on, and stars that a lock carried go with the lock
    const stays = new Map<string, 'hand' | 'lock'>()
    // The last answer of `reroll`, which a later roll can still replace
    let kept: { readonly opening: Opening, readonly why: 'hand' | 'lock' } | null = null
    const reroll = (toSeed: number): Opening | null => {
        const cast = host.cast()
        const code = systemCode()
        const [held, why] = [keeps(), stays.get(here())]
        const added = why ? why === 'hand' : code.addedTo(cast) > 0
        if (!held && !added) return null
        const rolled = held || isPicked(cast.bodies[0]!) ? null : code.seededOpening(cast.bodies[0]!.type, toSeed)
        // The next seed's group is enough where it has as many stars
        const opening = rolled && rolled.system.bodies.length >= cast.bodies.length ? rolled : code.rerollGroup(cast, toSeed, host.locks, cards.locks.arrangement.locked())
        kept = { opening, why: added ? 'hand' : 'lock' }
        return opening
    }

    const burster = (): string | null => {
        const { group } = host.knobs()
        const at = group ? groupFrame(group, host.pixels()).burster : null
        return at === null ? null : group!.bodies[at]!.id
    }
    /* By shape, for the way back to an arrangement of the same stars */
    let orbits: { readonly of: string, readonly triple?: System['centers'], readonly eight?: System['centers'] } | null = null
    const picker = setupStarPicker(host.tabs, {
        group: () => host.knobs().group ?? null, system: real, selected: host.selected, pick: host.pick, color: (id) => host.colors(id)[SURFACE]!.toHex(),
    })
    const cards = setupOrbitCards(list, {
        group: () => host.knobs().group ?? null,
        system: real, pose: host.pose, setPose: host.setPose, burster, settle: host.settle, remove, burst: host.burst,
        held: (id) => host.locks(id)('star'),
        colors: (id) => TONES.map((slot) => parseHex(host.colors(id)[slot]!.toHex())!),
        edit: (next, settled) => { host.edit(next(groupUp()), settled) },
        orbit: (outer, change, settled) => { host.edit(systemCode().moveOrbit(groupUp(), outer, change), settled) },
        resize: (id, size, settled) => { host.edit(systemCode().resize(groupUp(), id, size), settled) },
        shape: (shape) => {
            const cast = host.cast()
            const of = cast.bodies.map(({ type, seed }) => `${type} ${seed}`).join()
            const kept = orbits?.of === of ? orbits : { of }
            orbits = { ...kept, [systemCode().shapeOf(cast)]: cast.centers }
            host.edit(systemCode().reshape(cast, shape, kept[shape]), true)
        },
        kind: (id, type, kind) => {
            const turn = (): void => {
                swap(id, () => {
                    const body = groupUp().bodies.find((each) => each.id === id)!
                    return { type, choice: { ...(type === body.type ? body.choice : modelOf(type).seeded), kind, preset: null } as AnyChoice }
                })
            }
            if (host.loaded(type)) turn()
            else host.after([type], null, turn)
        },
        reroll: (id) => {
            const seed = Math.floor(Math.random() * 1_000_000)
            swap(id, () => ({ seed, choice: systemCode().freshChoice(host.cast(), id) }))
        },
    })

    const fedStar = (): string | null => {
        const { spill } = groupFrame(groupUp(), host.pixels())
        return spill ? groupUp().bodies[spill.receiver]!.id : null
    }
    const fits = (rings: readonly RingSpec[], index: number): boolean => groupRings(groupUp(), rings, host.pixels())[index]?.fitted !== null
    return {
        join, reroll, system: real, locks: cards.locks, mark: createStarMark(host.stage, host.stillMotion),
        forget: (): void => { stays.clear() },
        /* Call it once the page has the next seed and type */
        land: (opening: Opening | null): void => {
            if (kept && kept.opening === opening) stays.set(here(), kept.why)
            else stays.delete(here())
        },
        sync: (): void => {
            picker.sync()
            cards.sync()
        },
        /* False where the pick belongs to the whole world: on a lone star, on a group's first one, or None on a real system */
        dress: (type: StarTypeId, preset: string | null): boolean => {
            const { group } = host.knobs()
            const id = host.selected()
            if (!group || id === group.bodies[0]!.id || (preset === null && real())) return false
            swap(id, () => {
                const { presets, seeded } = modelOf(type)
                if (preset !== null) return { seed: presets.find((each) => each.id === preset)!.settings.seed, choice: { ...seeded, preset } as AnyChoice }
                const cast = host.cast()
                const at = cast.bodies.findIndex((body) => body.id === id)
                const [was, known] = [cast.bodies[at]!, systemCode().castOf(cast).system.bodies[at]]
                return { choice: known?.type === was.type && known.seed === was.seed ? known.choice : seeded }
            })
            return true
        },
        places: (index: number): readonly RingPlace[] => {
            const ring = worn()[index]!
            const fed = fedStar()
            const reason = (id: string, label: string): string | null => {
                if (isDisk(ring)) {
                    if (worn().some((other, i) => i !== index && isDisk(other) && other.circles === id)) return `${label} already wears a Disk.`
                    if (id === fed) return `The gas stream already gives ${label} a disk.`
                }
                return fits(systemCode().settleRings(groupUp(), worn().map((other, i) => i === index ? { ...ring, circles: id } : other)), index) ? null : `${label} has no room for it.`
            }
            return [...groupUp().bodies.map(({ id }, i) => [id, `Star ${'ABC'[i]!}`] as const), [EVERYONE, 'Everyone'] as const].map(([id, label]) => ({ id, label, no: reason(id, label) }))
        },
        missing: (index: number): string | null => {
            const ring = worn()[index]!
            return isDisk(ring) && ring.circles === fedStar() ? 'The gas stream\'s disk takes its place.'
                : fits(worn(), index) ? null : 'It has no room here, so it stays hidden. Try a wider orbit or a smaller ring.'
        },
    }
}
export type Companions = ReturnType<typeof createCompanions>
