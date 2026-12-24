import { beforeAll, describe, expect, it } from 'vitest'
import { HELD_IDS, SEEDED_STAR, lookOf, starOf, standingStar, type StarChoice } from './choice'
import { modelOf, loadModel, type AnyChoice } from './family'
import { followStar, keepLocks, type SharedValues, type StarCard } from './follow'
import { PRESETS } from './presets'
import { KNOBS, type Star } from './spec'

beforeAll(async () => { await loadModel('deadStar') })
const free = (): boolean => false
const only = (...cards: readonly StarCard[]) => (card: StarCard): boolean => cards.includes(card)
const all = (): boolean => true
const hot: StarChoice = { ...SEEDED_STAR, kind: 'normal', kelvin: 30000, luminosity: 0 }
const cool: StarChoice = { ...hot, kelvin: 3000, luminosity: 1 }

describe('followStar', () => {
    const [before, after] = [standingStar(5, hot), { ...standingStar(5, cool), scale: 1.4, tilt: 40, tip: -9, pivot: 200, detail: 2 }]
    const standing: SharedValues = { ...before, cover: null }

    it('moves what nobody touched and keeps the rest', () => {
        expect(followStar(before, after, standing, free)).toEqual({ ...after, cover: null })
        const moved = { scale: 2.5, detail: before.detail + 1, cover: 0.93, tilt: before.tilt + 1, tip: before.tip - 1, pivot: before.pivot + 3, colors: before.colors.map(() => '#123456') }
        expect(followStar(before, after, moved, free)).toEqual(moved)
        const one = ['#123456', ...before.colors.slice(1)]
        expect(followStar(before, after, { ...moved, tip: before.tip, colors: one }, free)).toEqual({ ...moved, tip: after.tip, colors: ['#123456', ...after.colors.slice(1)] })
    })
    it('counts a whole turn as untouched, and a Cover that matches the class', () => {
        const turned = followStar(before, after, { ...standing, tilt: before.tilt + 360, cover: Math.round(before.cover * 100) / 100 }, free)
        expect([turned.tilt, turned.cover]).toEqual([40, null])
    })
    it('leaves a locked card alone, and pins the Cover it showed', () => {
        const held = followStar(before, after, standing, only('surface', 'pose', 'star'))
        expect(held).toMatchObject({ scale: before.scale, detail: before.detail, tilt: before.tilt, tip: before.tip, pivot: before.pivot, colors: before.colors })
        expect(held.cover).toBeCloseTo(before.cover, 2)
    })
})

describe('keepLocks', () => {
    const from = (seed: number, choice = SEEDED_STAR) => ({ seed, choice })

    it('changes nothing without a lock, except a temperature that the kind can\'t have', () => {
        expect(keepLocks(from(5), 6, cool, free)).toEqual(cool)
        expect(keepLocks(from(5, hot), 5, { ...hot, kind: 'brownDwarf' }, free).kelvin).toBeNull()
        expect(keepLocks(from(5, hot), 5, { ...hot, kind: 'fastSpinner' }, free).kelvin).toBe(30000)
    })
    it.each(['star', 'surface', 'corona', 'motion'] as const)('keeps a locked %s card through a new seed, a preset, and a class change', (card) => {
        const presets = PRESETS.map(({ id, settings }) => [settings.seed, { ...SEEDED_STAR, preset: id }] as const)
        const starts = [...Array.from({ length: 40 }, (_, seed) => [seed + 1, SEEDED_STAR] as const), ...presets]
        const shownOn = (star: Star, choice: StarChoice) => ({
            star: [star.kind, star.kelvin, star.luminosity], surface: [lookOf(choice, star).first], corona: [star.corona], motion: [],
        })[card]
        const steps = (star: Star): [string, number][] => HELD_IDS.filter((id) => KNOBS[id].group === card).map((id) => [id, star.knobs[id] / KNOBS[id].range[2]])
        const lost = new Set<string>()
        for (const [seed, choice] of starts) for (const [to, next] of [[91, SEEDED_STAR], [44, SEEDED_STAR], [5, hot], [5, cool], ...presets] as const) {
            const kept = keepLocks(from(seed, choice), to, next, only(card))
            const [was, now] = [starOf(seed, choice), starOf(to, kept)]
            const name = `${choice.preset ?? seed} to ${next.preset ?? to}`
            if (shownOn(was, choice).join() !== shownOn(now, kept).join()) lost.add(`${name}: ${shownOn(now, kept).join()}`)
            const after = steps(now)
            // Links carry whole slider steps, so a held value may round
            for (const [index, [id, value]] of steps(was).entries()) if (Math.abs(after[index]![1] - value) > 0.501) lost.add(`${name}: ${id}`)
        }
        expect([...lost]).toEqual([])
    })
    it('keeps a lock\'s Rotation from starting a turn under reduced motion, and lets a hand\'s through', () => {
        const hand = { scale: 1, detail: 0, cover: 0.5, tip: 0, pivot: 0 }
        for (const type of ['star', 'deadStar'] as const) {
            const { seeded, keepLocks: keep, resolve } = modelOf(type)
            const moves = (choice: AnyChoice, calm: boolean) => { const { rotation, churn } = resolve(7, choice, hand, calm).knobs; return [rotation, churn] }
            const motion = only('motion')
            const once = keep({ seed: 5, choice: seeded }, 7, seeded, motion)
            const twice = keep({ seed: 6, choice: once }, 7, seeded, motion)
            const { rotation, churn } = once.held as { rotation: number, churn: number }
            for (const kept of [once, twice, keep({ seed: 7, choice: once }, 7, { ...once, color: 'vivid' }, free)]) {
                expect(moves(kept, false), type).toEqual([rotation, churn])
                expect(moves(kept, true), type).toEqual([0, churn * 0.3])
            }
            const moved = keep({ seed: 7, choice: once }, 7, { ...once, held: { ...once.held, rotation: 3 } } as AnyChoice, free)
            expect(moves(moved, true), type).toEqual([3, churn * 0.3])
            expect(moves(keep({ seed: 7, choice: moved }, 9, seeded, motion), true), type).toEqual([3, churn * 0.3])
        }
    })
    it('holds nothing where nothing would change', () => {
        expect(keepLocks(from(5), 5, SEEDED_STAR, all)).toEqual(SEEDED_STAR)
        expect(keepLocks(from(5), 9, SEEDED_STAR, only('pose'))).toEqual(SEEDED_STAR)
    })
})
