import { beforeAll, describe, expect, it } from 'vitest'
import { loadModel } from '../star/family'
import { HELD_IDS, SEEDED_DEAD, deadOf, wornLooks } from './choice'
import { keepLocks } from './follow'
import { DEAD_MODEL } from './model'
import { followStarRings } from '../ring/seeded'
import { standingRing } from '../ring/spec'
import { SLOTS } from './palettes'
import { PRESETS } from './presets'
import { readoutOf } from './readout'
import { KINDS, KIND_IDS, KNOBS, KNOB_IDS, SEED_ODDS, resolveDead, rollDead, settingsFor } from './spec'

beforeAll(async () => { await loadModel('deadStar') })

describe('dead star model', () => {
    it('resolves every preset inside its ranges', () => {
        for (const { settings, id } of PRESETS) {
            const star = resolveDead(settings)
            expect(star.kelvin, id).toBe(settings.preset!.kelvin)
            expect(star.kind, id).toBe(settings.kind)
            expect(star.colors).toHaveLength(SLOTS.length)
            for (const color of star.colors) expect(color, id).toMatch(/^#[0-9a-f]{6}$/)
            for (const knob of KNOB_IDS) {
                const [low, high] = KNOBS[knob].range
                expect(star.knobs[knob], `${id} ${knob}`).toBeGreaterThanOrEqual(low)
                expect(star.knobs[knob], `${id} ${knob}`).toBeLessThanOrEqual(high)
            }
        }
    })
    it('holds the odds over 20,000 seeds', () => {
        const rolls = Array.from({ length: 20_000 }, (_, i) => rollDead(i + 1))
        const rate = (list: readonly unknown[], all: readonly unknown[]): number => list.length / all.length
        for (const id of KIND_IDS) expect(rate(rolls.filter(({ kind }) => kind === id), rolls), id).toBeCloseTo(KINDS[id].odds, 1.7)
        const dwarfs = rolls.filter(({ kind }) => kind === 'whiteDwarf')
        expect(rate(dwarfs.filter(({ twoFaced }) => twoFaced > 0), dwarfs)).toBeCloseTo(SEED_ODDS.twoFaced, 1.9)
        expect(rolls.some(({ kind, twoFaced }) => kind !== 'whiteDwarf' && twoFaced > 0)).toBe(false)
        const wrecks = dwarfs.filter(({ debris }) => debris)
        expect(rate(wrecks, dwarfs)).toBeCloseTo(SEED_ODDS.debris, 1.7)
        expect(rolls.some(({ kind, debris }) => kind !== 'whiteDwarf' && debris)).toBe(false)
        const sets = Array.from({ length: 20_000 }, (_, i) => DEAD_MODEL.rings(i + 1, ['#ffffff', '#335577']))
        const worn = sets.flat()
        expect(worn).toHaveLength(wrecks.length)
        for (const [style, odds] of [['rubble', 0.4], ['broken', 0.2], ['dust', 0.2], ['disk', 0.2]] as const) expect(rate(worn.filter((ring) => ring.style === style), worn), style).toBeCloseTo(odds, 1)
        expect(worn.some(({ disk }) => disk?.look === 'gas')).toBe(false)
        expect(rate(rolls.filter(({ impossible }) => impossible), rolls)).toBeCloseTo(SEED_ODDS.impossible, 1.9)
        for (const { kind, kelvin } of rolls) if (kelvin < KINDS[kind].kelvin[0] || kelvin > KINDS[kind].kelvin[1]) throw new Error(`${kind} at ${kelvin} K`)
    })
    it('grows crystal as a white dwarf cools', () => {
        const at = (kelvin: number): number => resolveDead(settingsFor(1, { kind: 'whiteDwarf', kelvin })).knobs.crystal
        expect([at(20_000), at(13_000), at(5000), at(3500)]).toEqual([0, 0, 1, 1])
        expect(at(8000)).toBeGreaterThan(at(10_000))
    })
    it('scars a white dwarf only under debris', () => {
        const cover = (debris: boolean): number => resolveDead(settingsFor(4, { kind: 'whiteDwarf', debris })).knobs.cover
        expect(cover(false)).toBe(0)
        expect(cover(true)).toBeGreaterThan(0.3)
    })
    it('keeps a locked card through a new seed, a preset, and a kind change', () => {
        const nexts = [[91, SEEDED_DEAD], [44, SEEDED_DEAD], [5, { ...SEEDED_DEAD, kind: 'magnetar', kelvin: 2_000_000 }], ...PRESETS.map(({ id, settings: { seed } }) => [seed, { ...SEEDED_DEAD, preset: id }] as const)] as const
        for (const [seed, choice] of [...Array.from({ length: 30 }, (_, i) => [i + 1, SEEDED_DEAD] as const), ...nexts]) for (const [to, next] of nexts) for (const card of ['star', 'surface', 'corona', 'motion'] as const) {
            const kept = keepLocks({ seed, choice }, to, next, (each) => each === card)
            const [was, now] = [deadOf(seed, choice), deadOf(to, kept)]
            const name = `${card}: ${choice.preset ?? seed} to ${next.preset ?? to}`
            if (card === 'star') expect([now.kind, now.kelvin], name).toEqual([was.kind, was.kelvin])
            if (card === 'corona') expect(wornLooks(to, kept).glow, name).toBe(wornLooks(seed, choice).glow)
            if (card === 'surface' && was.kind === 'whiteDwarf') expect(wornLooks(to, kept), name).toMatchObject({ ripples: wornLooks(seed, choice).ripples, crystal: wornLooks(seed, choice).crystal })
            for (const id of HELD_IDS) if (KNOBS[id].card === card && KNOBS[id].kinds[was.kind] !== undefined && KNOBS[id].kinds[now.kind] !== undefined) {
                expect(Math.abs(now.knobs[id] - was.knobs[id]), `${name} ${id}`).toBeLessThanOrEqual(KNOBS[id].range[2] / 2 + 1e-9)
            }
        }
        expect(keepLocks({ seed: 5, choice: SEEDED_DEAD }, 5, SEEDED_DEAD, () => true)).toEqual(SEEDED_DEAD)
        const janus = { ...SEEDED_DEAD, preset: 'janus' }
        const surface = (card: string): boolean => card === 'surface'
        const away = keepLocks({ seed: 5, choice: janus }, 5, { ...janus, preset: null, kind: 'neutronStar' }, surface)
        const { twoFaced, crystal, ripples } = deadOf(5, janus).knobs
        expect(deadOf(5, keepLocks({ seed: 5, choice: away }, 5, { ...away, kind: 'whiteDwarf' }, surface)).knobs).toMatchObject({ twoFaced, crystal, ripples })
        const hidden = { ...SEEDED_DEAD, kind: 'magnetar', held: { crystal: 1, size: 0.5 } } as const
        expect(keepLocks({ seed: 5, choice: hidden }, 6, { ...SEEDED_DEAD, kind: 'magnetar' }, (card) => card === 'surface').held).toMatchObject({ crystal: 1 })
        expect(keepLocks({ seed: 5, choice: SEEDED_DEAD }, 5, { ...SEEDED_DEAD, kind: 'neutronStar', kelvin: 9000 }, () => false).kelvin).toBeNull()
    })
    it('brings and drops its debris with the kind, and leaves other rings alone', () => {
        const palette = ['#ffffff', '#335577']
        const worn = (kind: typeof KIND_IDS[number]) => ({ choice: { ...SEEDED_DEAD, kind }, palette })
        const [dwarf, other, hand] = [worn('whiteDwarf'), worn('magnetar'), standingRing()]
        for (const wanted of ['disk', 'ring'] as const) {
            const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => rollDead(i, 'whiteDwarf').debris === wanted)!
            const own = DEAD_MODEL.rings(seed, palette, dwarf.choice)[0]!
            const follow = (from: typeof dwarf, to: typeof dwarf, ...rings: typeof own[]) => followStarRings('deadStar', seed, from, to, rings)
            expect(follow(dwarf, other, own, hand), wanted).toEqual([hand])
            expect(follow(other, dwarf), wanted).toEqual([own])
            expect(follow(other, dwarf, hand), wanted).toEqual(wanted === 'disk' ? [hand, own] : [hand])
            const recolored = follow(dwarf, { ...dwarf, palette: ['#ffcc00', '#883300'] }, own, hand)
            const [bronze] = DEAD_MODEL.rings(seed, ['#ffcc00', '#883300'], dwarf.choice)
            expect(recolored).toEqual([{ ...own, colors: bronze!.colors }, hand])
            expect(follow({ ...dwarf, palette: ['#ffcc00', '#883300'] }, other, ...recolored), `${wanted}, recolored`).toEqual([hand])
        }
    })
    it('names the class from what is drawn', () => {
        const read = (choice: Partial<typeof SEEDED_DEAD>, cover: number, preset: string | null = null) =>
            readoutOf(deadOf(0, { ...SEEDED_DEAD, kind: 'whiteDwarf', ...choice }), PRESETS.find(({ id }) => id === preset) ?? null, cover).line.split(',')[0]
        expect(read({ kelvin: 10_000 }, 0.01)).toBe('DZ5')
        expect(read({ kelvin: 20_000 }, 1)).not.toMatch(/^DZ/)
        for (let seed = 0; seed < 30; seed++) expect(readoutOf(deadOf(seed, { ...SEEDED_DEAD, kind: 'whiteDwarf', kelvin: 9000, held: { twoFaced: 0.5 } }), null, 0).line).toMatch(/^DA6,/)
        expect(read({ preset: 'vanMaanen' }, 0, 'vanMaanen')).toBe('DZ8')
        expect(read({ preset: 'vanMaanen', held: { twoFaced: 0.5 } }, 0, 'vanMaanen')).toBe('DA8')
        expect(read({ preset: 'siriusB' }, 1, 'siriusB')).toBe('DA2')
    })
    it('never flashes under reduced motion', () => {
        expect(resolveDead(settingsFor(1, { kind: 'magnetar', held: { quakes: 1 } }), true).knobs.quakes).toBe(0)
    })
})
