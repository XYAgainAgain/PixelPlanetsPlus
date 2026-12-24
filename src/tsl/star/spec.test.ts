import { describe, expect, it } from 'vitest'
import { toLch } from '../oklch'
import { trueColors, vividColors } from './palettes'
import {
    KINDS, KIND_IDS, KNOBS, KNOB_IDS, SEED_ODDS, classCode, classTraits, loopOf, radiusOf, resolveStar, rollStar, settingsFor, withKind,
} from './spec'
import { bestBuddy, placeBuddy } from './buddy'
import { PRESETS } from './presets'
import { GIANTS, REAL_STARS } from './classes'

const SEEDS = 20000
const rolls = Array.from({ length: SEEDS }, (_, seed) => rollStar(seed + 1))
const share = (test: (roll: typeof rolls[number]) => boolean, of = rolls): number => of.filter(test).length / of.length
const sweep = (kind: typeof KIND_IDS[number], steps = 400): number[] => {
    const [low, high] = KINDS[kind].kelvin
    return Array.from({ length: steps + 1 }, (_, i) => low * (high / low) ** (i / steps))
}

describe('the scale buddy', () => {
    it('suits each size of star, from a neutron star to a supergiant', () => {
        const picks = [[1.77e-5, 22], [0.0049, 100], [0.0125, 100], [0.0125, 2048], [0.16, 100], [1, 32], [1, 100], [3, 100], [60, 100], [764, 100], [1450, 100]] as const
        expect(picks.map(([star, ball]) => bestBuddy(star, ball))).toEqual(
            ['manhattan', 'earth', 'earth', 'earth', 'jupiter', 'jupiter', 'jupiter', 'sun', 'sun', 'earthOrbit', 'marsOrbit'])
    })
    it('draws true widths, and an edge or a dot past them', () => {
        const width = (star: number, ball: number, pick: Parameters<typeof placeBuddy>[0]) => { const { width, fit } = placeBuddy(pick, star, ball, 80, 100); return [width, fit] }
        expect([width(1, 1000, 'jupiter'), width(0.0125, 1000, 'earth'), width(1.77e-5, 1000, 'everest')]).toEqual([[100, 'whole'], [733, 'whole'], [568, 'whole']])
        expect([width(1, 100, 'everest'), width(0.16, 100, 'sun')]).toEqual([[1, 'dot'], [40, 'edge']])
    })
})

describe('the seeds', () => {
    it('follow the ruled odds', () => {
        for (const kind of ['wolfRayet', 'carbon', 'baby', 'fastSpinner'] as const) expect(share((roll) => roll.kind === kind)).toBeCloseTo(SEED_ODDS.oddball, 1.8)
        expect(share((roll) => roll.impossible)).toBeCloseTo(SEED_ODDS.impossible, 2)
        const normal = rolls.filter(({ kind }) => kind === 'normal')
        expect(share(({ luminosity }) => luminosity > 0.3, normal)).toBeCloseTo(SEED_ODDS.giant, 1.7)
    })
    it('give every main-sequence class about the same share', () => {
        const dwarfs = rolls.filter(({ kind, luminosity }) => kind === 'normal' && luminosity < 0.3)
        for (const letter of 'OBAFGKM') {
            const part = share((roll) => classCode(roll)[0] === letter, dwarfs)
            expect(part, letter).toBeGreaterThan(0.12)
            expect(part, letter).toBeLessThan(0.17)
        }
    })
    it('roll the same star every time', () => { expect(resolveStar(settingsFor(77))).toEqual(resolveStar(settingsFor(77))) })
})

describe('the class', () => {
    it('keeps every knob in range', () => {
        const inside = (knobs: ReturnType<typeof resolveStar>['knobs'], name: string) => {
            for (const id of KNOB_IDS) {
                const [low, high] = KNOBS[id].range
                expect(knobs[id], `${name} ${id}`).toBeGreaterThanOrEqual(low)
                expect(knobs[id], `${name} ${id}`).toBeLessThanOrEqual(high)
            }
        }
        for (let seed = 1; seed <= 1500; seed += 1) inside(resolveStar(settingsFor(seed)).knobs, `seed ${seed}`)
        for (const { id, settings } of PRESETS) inside(resolveStar(settings).knobs, id)
        // A preset can't set a second look: the menu's None stores null, which follows the preset
        expect(PRESETS.filter(({ look }) => look?.second)).toEqual([])
    })
    it('glides with temperature and luminosity', () => {
        for (const kind of KIND_IDS) for (const luminosity of [0, 0.25, 0.5, 0.75, 1]) {
            const line = sweep(kind).map((kelvin) => classTraits(kind, kelvin, luminosity))
            for (let i = 1; i < line.length; i += 1) for (const id of KNOB_IDS) {
                const [low, high] = KNOBS[id].range
                expect(Math.abs(line[i]![id] - line[i - 1]![id]) / (high - low), `${kind} ${id}`).toBeLessThan(0.03)
            }
        }
        for (const kelvin of [2500, 5770, 12000, 40000]) for (let i = 0; i < 100; i += 1) {
            const [a, b] = [classTraits('normal', kelvin, i / 100), classTraits('normal', kelvin, (i + 1) / 100)]
            for (const id of KNOB_IDS) expect(Math.abs(a[id] - b[id]) / (KNOBS[id].range[1] - KNOBS[id].range[0]), id).toBeLessThan(0.03)
        }
    })
    it('leaves a moved knob alone until it is reset', () => {
        const held = settingsFor(5, { kind: 'normal', kelvin: 5770, held: { reach: 1.23 } })
        const hot = resolveStar({ ...held, kelvin: 30000 })
        expect(hot.knobs.reach).toBe(1.23)
        expect(hot.knobs.contrast).not.toBe(resolveStar(held).knobs.contrast)
        expect(resolveStar(withKind(held, 'carbon')).knobs.reach).toBe(1.23)
        expect(resolveStar({ ...held, held: {} }).knobs.reach).toBe(resolveStar(held).standing.reach)
    })
    it('keeps a preset under the hand edits', () => {
        const sun = PRESETS.find(({ id }) => id === 'sun')!.settings
        const { cover, activity } = resolveStar(sun).knobs
        expect(sun.held).toEqual({})
        const edited = { ...sun, held: { cover: 0.9 }, kelvin: 9000 }
        expect(resolveStar(edited).knobs).toMatchObject({ cover: 0.9, activity })
        expect(resolveStar(edited).standing.cover).toBe(cover)
        expect(resolveStar({ ...edited, kelvin: null }).kelvin).toBe(REAL_STARS.sun.kelvin)
        const other = withKind({ ...sun, held: { cover: 0.9 } }, 'wolfRayet')
        const plain = resolveStar(settingsFor(sun.seed, { kind: 'wolfRayet' }))
        expect(resolveStar(other)).toEqual({ ...plain, knobs: { ...plain.knobs, cover: 0.9 } })
    })
    it('holds a preset still for reduced motion', () => {
        for (const { id, settings } of PRESETS) expect(resolveStar(settings, true).knobs, id).toMatchObject({ rotation: 0, pulse: 0 })
    })
    it('drops a temperature the new kind cannot have', () => {
        expect(withKind(settingsFor(5, { kind: 'normal', kelvin: 5770 }), 'brownDwarf').kelvin).toBeNull()
        expect(withKind(settingsFor(5, { kind: 'normal', kelvin: 3200 }), 'carbon').kelvin).toBe(3200)
    })
})

describe('the facts', () => {
    it('reach the real presets whole', () => {
        for (const { real, settings } of PRESETS) if (real) expect(resolveStar(settings).kelvin, real).toBe(REAL_STARS[real].kelvin)
    })
    it('carry code and width past both ends of every giant class', () => {
        for (const [name, luminosity] of [['IV', 0.2], ['III', 0.4], ['II', 0.6], ['Ib', 0.8], ['Ia', 1]] as const) {
            const rows = GIANTS[name]
            const usual = GIANTS.III
            const code = (kelvin: number): string => classCode({ kind: 'normal', kelvin, luminosity })
            const radius = (kelvin: number): number => radiusOf({ kind: 'normal', kelvin, luminosity })
            expect(code(45000), name).toBe(rows[0]!.kelvin * 1.02 < 45000 ? `O3${name}` : `${rows[0]!.type}${name}`)
            expect(code(usual[usual.length - 1]!.kelvin * 0.9).startsWith('M'), name).toBe(true)
            for (const end of [rows[0]!, rows[rows.length - 1]!]) {
                expect(radius(end.kelvin), name).toBeCloseTo(end.radius, 5)
                expect(radius(end.kelvin * 1.001) / radius(end.kelvin * 0.999), name).toBeCloseTo(1, 1)
            }
        }
        const subgiant = [4600, 4200, 3900, 3500].map((kelvin) => radiusOf({ kind: 'normal', kelvin, luminosity: 0.2 }))
        for (let i = 1; i < subgiant.length; i += 1) expect(subgiant[i]!).toBeGreaterThan(subgiant[i - 1]!)
    })
    it('give a sound code and width everywhere', () => {
        expect(classCode({ kind: 'normal', kelvin: 5772, luminosity: 0 })).toBe('G2V')
        expect(radiusOf({ kind: 'normal', kelvin: 5772, luminosity: 0 })).toBeCloseTo(1, 1)
        for (const kind of KIND_IDS) for (const luminosity of [0, 0.2, 0.4, 0.6, 0.8, 1]) for (const kelvin of sweep(kind, 60)) {
            expect(classCode({ kind, kelvin, luminosity })).not.toContain('undefined')
            const radius = radiusOf({ kind, kelvin, luminosity })
            expect(radius).toBeGreaterThan(0.05)
            expect(radius).toBeLessThan(2000)
        }
    })
})

describe('the palettes', () => {
    it('fall in clear steps and keep color in the shadows', () => {
        for (const [table, kind] of [['vivid', 'brownDwarf'], ['vivid', 'normal'], ['wolfRayet', 'wolfRayet'], ['carbon', 'carbon'], ['baby', 'baby']] as const) {
            for (const kelvin of sweep(kind, 120)) {
                const lch = vividColors(kelvin, table).map(toLch)
                for (let i = 1; i < 7; i += 1) expect(lch[i - 1]![0] - lch[i]![0], `${table} ${kelvin} step ${i}`).toBeGreaterThan(0.012)
                for (const i of [5, 6]) expect(lch[i]![1], `${table} ${kelvin} shadow ${i}`).toBeGreaterThan(0.01)
            }
        }
    })
    it('give hot stars four tones the eye can tell apart', () => {
        for (const colors of [vividColors, trueColors]) for (const kelvin of sweep('normal', 200).filter((each) => each > 7000)) {
            const lch = colors(kelvin).map(toLch)
            for (let i = 1; i < 4; i += 1) expect(lch[i - 1]![0] - lch[i]![0], `${colors.name} ${kelvin} step ${i}`).toBeGreaterThan(0.02)
        }
    })
    it('never turn pink between gold and blue', () => {
        for (const colors of [vividColors, trueColors]) for (const kelvin of sweep('normal', 400).filter((each) => each > 6200 && each < 9500)) {
            colors(kelvin).slice(0, 10).map(toLch).forEach(([light, chroma, hue], slot) => {
                expect(light > 0.45 && chroma > 0.03 && (hue > 290 || hue < 35), `${colors.name} ${Math.round(kelvin)} slot ${slot}: ${chroma.toFixed(3)} at ${Math.round(hue)}`).toBe(false)
            })
        }
    })
    it('run every preset from hot to cold', () => {
        // Its yolk is darker than its white on purpose
        for (const { id, settings } of PRESETS) if (id !== 'Sunny Side Up') {
            const lch = resolveStar(settings).colors.map(toLch)
            for (let i = 1; i < 7; i += 1) expect(lch[i - 1]![0] - lch[i]![0], `${id} step ${i}`).toBeGreaterThan(0.012)
        }
    })
    it('keep soot apart from the glow behind it', () => {
        for (const kelvin of sweep('carbon', 40)) {
            const lch = vividColors(kelvin, 'carbon').map(toLch)
            expect(lch[9]![0] - lch[5]![0]).toBeGreaterThan(0.07)
        }
    })
    it('never jump', () => {
        const line = sweep('normal').map((kelvin) => vividColors(kelvin).map(toLch))
        for (let i = 1; i < line.length; i += 1) line[i]!.forEach(([light, chroma], slot) => {
            const [before, was] = line[i - 1]![slot]!
            expect(Math.abs(light - before) + Math.abs(chroma - was)).toBeLessThan(0.035)
        })
    })
})

describe('the loop', () => {
    it('holds whole cycles', () => {
        for (const rotation of [-8, -0.7, 0, 0.4, 3.3]) for (const churn of [0, 0.3, 4, 12]) {
            const { churns, pulses, turns, seconds } = loopOf({ rotation, churn })
            for (const value of [churns, pulses, turns]) expect(Number.isInteger(value)).toBe(true)
            expect(seconds).toBeGreaterThan(0)
            expect(churns > 0).toBe(churn > 0)
        }
    })
})
