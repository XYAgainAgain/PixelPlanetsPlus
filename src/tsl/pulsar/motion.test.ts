import { describe, expect, it } from 'vitest'
import { LIVE_EXPOSURE, MOST_SAMPLES, exposureOf, liveExposure, loopExposure, loopOf } from './motion'
import {
    COLOR_SETS, DEFAULT_PULSAR, LOOK_NAMES, NUMBER_KNOBS, RANGES, SLOTS, STYLE_IDS, hertzAt, lookOf, randomScheme, seededColors, seededPulsar, snapKnob, spinPosition, UPRIGHT,
} from './spec'

const HEX = /^#[0-9a-f]{6}$/
const POSED = { ...DEFAULT_PULSAR, ...UPRIGHT, tip: 22 }

describe('pulsar motion', () => {
    it('rounds each loop to whole turns, and gives a slow pulsar one turn a loop', () => {
        expect(loopOf(1, 12.5)).toEqual({ turns: 13, seconds: 12.5 })
        expect(loopOf(716, 5)).toEqual({ turns: 3580, seconds: 5 })
        expect(loopOf(0.05, 5)).toEqual({ turns: 1, seconds: 20 })
        expect(loopOf(0, 5)).toEqual({ turns: 0, seconds: 5 })
        expect(loopOf(-1, 5)).toEqual({ turns: -5, seconds: 5 })
        expect(loopOf(-0.05, 5)).toEqual({ turns: -1, seconds: 20 })
    })

    it('opens an animation frame for the spin it shows, a slow one included', () => {
        const slow = { ...POSED, spin: 0.05 }
        expect(loopExposure(slow, 0.25, 5, 1 / 12)).toEqual(exposureOf(slow, 0.25, 1 / 5 / 12))
        expect(loopExposure({ ...POSED, spin: 0.09 }, 0.25, 5, 1 / 12)).toEqual(loopExposure({ ...POSED, spin: 0.11 }, 0.25, 5, 1 / 12))
        expect(liveExposure(POSED, 0.4)).toEqual(exposureOf(POSED, 0.4 * POSED.spin, POSED.spin * LIVE_EXPOSURE))
    })

    it('samples an exposure by the turn it spans, up to a whole turn that holds still', () => {
        expect(exposureOf(POSED, 0.3, 1 / 60).samples).toBe(1)
        expect(exposureOf(POSED, 0.3, 1 / 12).samples).toBe(3)
        expect(exposureOf(POSED, 0.3, 0.9).samples).toBe(MOST_SAMPLES)
        const whole = exposureOf(POSED, 0.3, 1500 / 60)
        expect(whole).toMatchObject({ samples: MOST_SAMPLES, whole: true })
        expect(exposureOf(POSED, 7.81, 1)).toEqual(whole)
        expect(exposureOf(POSED, 0.3, 0.9).whole).toBe(false)
    })

    it('closes every loop on the frame it opened with', () => {
        for (const [spin, pivot] of [[0.1, 0], [0.5, 0], [1, 0], [13, 0], [716, 0], [1500, 0], [1, 137], [13, 360]] as const) {
            const spec = { ...POSED, spin, pivot }
            const [first, last] = [0, 1].map((phase) => loopExposure(spec, phase, 60 / 12, 1 / 12))
            first!.poses.forEach((pose, i) => {
                pose.magnetic.flat().forEach((value, k) => { expect(last!.poses[i]!.magnetic.flat()[k]).toBeCloseTo(value, 9) })
            })
            expect(last!.pulse).toBeCloseTo(first!.pulse, 9)
        }
    })
})

describe('pulsar settings', () => {
    it('fills every look with knobs a link can hold and a full set of colors', () => {
        expect(LOOK_NAMES).toHaveLength(10)
        for (const name of LOOK_NAMES) {
            const { seed, colors, knobs } = lookOf(name)
            expect(Number.isSafeInteger(seed)).toBe(true)
            expect(STYLE_IDS).toContain(knobs.style)
            for (const key of NUMBER_KNOBS) expect(snapKnob(key, knobs[key])).toBe(knobs[key])
            expect(colors).toHaveLength(SLOTS.length)
            for (const color of colors) expect(color).toMatch(HEX)
        }
        expect(lookOf('Millisecond Pulsar').knobs.spin).toBe(716)
        for (let seed = 0; seed < 300; seed += 1) {
            const knobs = seededPulsar(seed)
            for (const key of NUMBER_KNOBS) expect(snapKnob(key, knobs[key])).toBe(knobs[key])
        }
        for (const { colors } of Object.values(COLOR_SETS)) expect(colors).toHaveLength(SLOTS.length)
    })

    it('picks seeded colors the same way Random Palette does', () => {
        expect(seededColors(5)).toEqual(seededColors(5))
        expect(seededColors(5)).not.toEqual(seededColors(6))
        let calls = 0
        expect(randomScheme(() => (calls++ % 4) / 4)).toHaveLength(SLOTS.length)
    })

    it('maps the Spin Rate slider over its whole range, and back', () => {
        expect(hertzAt(0)).toBe(RANGES.spin[0])
        expect(hertzAt(1000)).toBe(RANGES.spin[1])
        expect(hertzAt(spinPosition(1))).toBe(1)
        for (let position = 0; position <= 1000; position += 37) expect(spinPosition(hertzAt(position))).toBeCloseTo(position, -1)
    })
})
