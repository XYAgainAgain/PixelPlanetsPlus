import { describe, expect, it } from 'vitest'
import { extent } from './view'
import { DISK_KNOBS, DISK_KNOB_IDS, DISK_LOOKS, DISK_LOOK_IDS, DISK_ODDS, MOST_LANES, burnRadius, diskColors, diskKnobs, diskOdds, diskOf as shapeOf, withDiskKnobs, type DiskKnobs, type DiskLookId } from './spec'
import { hostBody } from '../../export/layout'
import { followStarRings, seededRings, standingDisk } from '../ring/seeded'
import { defaultRing, isDisk, sameRing, type RingSpec } from '../ring/spec'
import { DEFAULT_KNOBS } from '../settings'
import { SEEDED_STAR, type StarChoice } from '../star/choice'
import { PLANETS } from '../values'
import { STAR_MODEL } from '../star/model'
import { PRESETS } from '../star/presets'
import { resolveStar, settingsFor } from '../star/spec'
import { toLch } from '../oklch'

const starOf = (part: Partial<StarChoice>): StarChoice => ({ ...SEEDED_STAR, ...part })
const diskOf = (seed: number, part: Partial<StarChoice> = {}, held: Partial<DiskKnobs> = {}, look?: DiskLookId) => {
    const star = starOf(part)
    return { ...shapeOf(withDiskKnobs(STAR_MODEL.disk(seed, star, look), held), hostBody(PLANETS.star, 100, { ...DEFAULT_KNOBS, star }, seed)), on: STAR_MODEL.rings(seed, [], star).length > 0 }
}
const shareOn = (part: Partial<StarChoice>, seeds = 3000): number => Array.from({ length: seeds }, (_, i) => diskOf(i + 1, part).on).filter(Boolean).length / seeds

describe('which stars get a disk', () => {
    it('follows the odds of each kind', () => {
        expect(shareOn({ kind: 'baby' })).toBeCloseTo(DISK_ODDS.baby, 1)
        expect(shareOn({ kind: 'fastSpinner' })).toBe(1)
        expect(shareOn({ kind: 'normal', kelvin: 8500, luminosity: 0 })).toBeCloseTo(DISK_ODDS.warmDwarf, 1)
        expect(shareOn({ kind: 'normal', kelvin: 3200, luminosity: 0 })).toBeCloseTo(DISK_ODDS.dwarf, 1)
        expect(shareOn({ kind: 'normal', kelvin: 4500, luminosity: 0.8 })).toBe(0)
        for (const kind of ['wolfRayet', 'carbon'] as const) expect(diskOdds({ kind, kelvin: 3000, luminosity: 0 })).toBe(0)
    })
    it('gives a disk to the young and fast presets and to no other', () => {
        for (const { id, settings } of PRESETS) {
            const { kind } = resolveStar(settings)
            expect(diskOf(settings.seed, { preset: id }).on, id).toBe(Boolean(settings.preset?.disk ?? (kind === 'baby' || kind === 'fastSpinner')))
        }
    })
    it('rolls every dust look about as often', () => {
        const looks = Array.from({ length: 3000 }, (_, i) => diskOf(i + 1, { kind: 'baby' }).look)
        const dust = DISK_LOOK_IDS.filter((id) => !DISK_LOOKS[id].gas)
        for (const look of dust) expect(looks.filter((rolled) => rolled === look).length / looks.length, look).toBeCloseTo(1 / dust.length, 1)
        expect(looks).not.toContain('gas')
    })
    it('never shows a seeded thick disk edge-on', () => {
        for (let seed = 1; seed < 400; seed += 1) {
            if (diskOf(seed, { kind: 'baby' }).on) expect(Math.abs(resolveStar(settingsFor(seed, { kind: 'baby' })).tip)).toBeGreaterThanOrEqual(22)
        }
    })
    it('gives a planet none until someone adds one, clear of its surface', () => {
        for (let seed = 1; seed < 400; seed += 1) for (const type of ['gasGiant1', 'islands'] as const) {
            expect(seededRings(type, seed, ['#ffffff']).some(isDisk)).toBe(false)
            expect(standingDisk(type, seed, ['#ffffff']).distance).toBeGreaterThanOrEqual(0.1)
        }
    })
})

describe('a Disk through a class change', () => {
    const [baby, sun, warm] = [starOf({ kind: 'baby' }), starOf({ kind: 'normal', kelvin: 5770, luminosity: 0.8 }), starOf({ kind: 'fastSpinner' })]
    const ring = STAR_MODEL.disk(3, baby)
    const bands = defaultRing()
    const follow = (from: typeof baby, to: typeof baby, rings: readonly RingSpec[], touched = false) =>
        followStarRings('star', 3, { choice: from, palette: [] }, { choice: to, palette: [] }, rings, { touched: () => touched })
    it('comes and goes while nobody touches it, and leaves other rings alone', () => {
        expect(follow(baby, sun, [bands, ring])).toEqual([bands])
        expect(follow(baby, sun, [ring], true)).toHaveLength(1)
        expect(follow(sun, baby, [bands])).toEqual([bands, ring])
        expect(follow(baby, warm, [ring])).toEqual([STAR_MODEL.disk(3, warm)])
        expect(follow(baby, sun, [])).toEqual([])
        expect(follow(sun, baby, [bands, bands, bands])).toHaveLength(3)
    })
    it('stays once it was edited, and only what was moved keeps its value', () => {
        const edited = withDiskKnobs(ring, { width: 0.7 })
        const [next] = follow(baby, sun, [edited])
        expect(diskKnobs(next as typeof ring)).toEqual({ ...diskKnobs(STAR_MODEL.disk(3, sun)), width: 0.7 })
        const gas = withDiskKnobs(ring, {}, 'gas')
        expect(follow(baby, sun, [gas])[0]!.disk!.look).toBe('gas')
        const added = [STAR_MODEL.disk(3, sun)]
        expect(sameRing(follow(sun, starOf({ kind: 'carbon' }), added)[0]!, added[0]!)).toBe(true)
    })
})

describe('where a disk lies', () => {
    it('keeps dust farther from a hotter star', () => {
        const distances = [2300, 3200, 5800, 9000, 15000, 40000].map(burnRadius)
        expect(distances).toEqual([...distances].sort((a, b) => a - b))
        expect(distances[0]).toBeLessThan(1.3)
        expect(distances.at(-1)).toBeGreaterThan(2)
    })
    it('keeps dust off the star at its widest and starts gas inside it', () => {
        for (let seed = 1; seed < 200; seed += 1) {
            const held = { outline: 0.1, pulse: 1 }
            expect(diskOf(seed, { kind: 'baby', held }).inner).toBeGreaterThan(1.1 * 1.07)
            expect(diskOf(seed, { kind: 'fastSpinner', held }).inner).toBeLessThan(0.9 * 0.93)
        }
    })
    it('holds every planet and its lane inside the reach', () => {
        for (let seed = 1; seed < 200; seed += 1) for (const width of [0.3, 4]) {
            const disk = diskOf(seed, { kind: 'baby' }, { width, gaps: 1, planets: MOST_LANES })
            expect(disk.lanes).toHaveLength(MOST_LANES)
            for (const { radius, half } of disk.lanes) {
                expect(radius - half).toBeGreaterThan(disk.inner)
                expect(radius + half).toBeLessThan(disk.outer)
            }
        }
    })
})

describe('the loop', () => {
    it('moves arms and planets by whole steps, and by at least one', () => {
        for (let seed = 1; seed < 50; seed += 1) for (const speed of [-3, -0.05, 0.05, 1, 2.35]) {
            const { armSteps, lanes, knobs } = diskOf(seed, { kind: 'baby' }, { speed })
            expect(Number.isInteger(armSteps) && armSteps >= 1, `${knobs.arms} arms`).toBe(true)
            for (const { laps } of lanes) expect(Number.isInteger(laps) && laps >= 1).toBe(true)
        }
        const still = diskOf(1, { kind: 'baby' }, { speed: 0 })
        expect([still.armSteps, ...still.lanes.map(({ laps }) => laps)].every((steps) => steps === 0)).toBe(true)
    })
    it('laps the outer planets', () => {
        const lanes = [...diskOf(4, { kind: 'baby' }, { speed: 3, width: 4 }).lanes].sort((a, b) => a.radius - b.radius)
        expect(lanes[0]!.laps).toBeGreaterThan(lanes.at(-1)!.laps)
    })
})

it('seeds every knob inside its range', () => {
    for (let seed = 1; seed < 300; seed += 1) for (const kind of ['baby', 'fastSpinner', 'normal'] as const) {
        const { knobs: standing } = diskOf(seed, { kind })
        for (const id of DISK_KNOB_IDS) {
            expect(standing[id]).toBeGreaterThanOrEqual(DISK_KNOBS[id].range[0])
            expect(standing[id]).toBeLessThanOrEqual(DISK_KNOBS[id].range[1])
        }
    }
})

it('darkens with every step of the palette', () => {
    for (const kelvin of [2300, 4200, 9400, 30000]) {
        const lights = diskColors(resolveStar(settingsFor(1, { kind: 'normal', kelvin })).colors).map((hex) => toLch(hex)[0])
        lights.slice(1).forEach((light, i) => { expect(light).toBeLessThan(lights[i]!) })
    }
})

it('bounds each half of the disk on screen, even pitched past face-on', () => {
    const [wide, tall, past] = [2.4, 0.3, 0.5]
    for (let degrees = -180; degrees <= 180; degrees += 7.5) for (const side of [1, -1] as const) {
        const pitch = degrees * Math.PI / 180
        const rises: number[] = []
        for (let flat = -wide; flat <= wide; flat += 0.05) for (let high = -tall; high <= tall; high += 0.05) {
            const toward = high * Math.sin(pitch) - flat * Math.cos(pitch)
            if (toward * side + past >= 0) rises.push(high * Math.cos(pitch) + flat * Math.sin(pitch))
        }
        const [low, high] = extent(wide, tall, pitch, side, past)
        expect(low).toBeLessThanOrEqual(Math.min(...rises) + 1e-9)
        expect(high).toBeGreaterThanOrEqual(Math.max(...rises) - 1e-9)
    }
})
