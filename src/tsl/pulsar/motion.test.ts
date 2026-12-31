import { describe, expect, it } from 'vitest'
import { flowAt } from '../../shared/pulsar/entry.js'
import { LIVE_EXPOSURE, MOST_SAMPLES, exposureOf, liveExposure, loopExposure, loopOf, openFor } from './motion'
import {
    COLOR_SETS, DEFAULT_PULSAR, LOOK_NAMES, NUMBER_KNOBS, RANGES, SLOTS, STYLE_IDS, hertzAt, lookOf, randomScheme, seededColors, seededPulsar, snapKnob, spinPosition, UPRIGHT,
} from './spec'
import { createTrail } from './trail'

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

    it('shows an eye above the equator what a tipped star shows', () => {
        const [height, heading] = [POSED.tip * Math.PI / 180, 1.1]
        const eye = [Math.cos(height) * Math.sin(heading), Math.sin(height), Math.cos(height) * Math.cos(heading)] as const
        for (const turn of [0, 0.1, 0.45, 0.8]) {
            const tipped = exposureOf({ ...POSED, roll: 0 }, turn, 0.001)
            const seen = exposureOf(POSED, turn - heading / (2 * Math.PI), 0.001, eye)
            expect(seen.pulse).toBeCloseTo(tipped.pulse, 6)
            expect(seen.flare).toBeCloseTo(tipped.flare, 6)
        }
    })

    it('opens an animation frame for the spin it shows, a slow one included', () => {
        const slow = { ...POSED, spin: 0.05 }
        expect(loopExposure(slow, 0.25, 5, 1 / 12)).toEqual(exposureOf(slow, 0.25, 1 / 5 / 12))
        expect(loopExposure({ ...POSED, spin: 0.09 }, 0.25, 5, 1 / 12)).toEqual(loopExposure({ ...POSED, spin: 0.11 }, 0.25, 5, 1 / 12))
        expect(liveExposure(POSED, 0.4)).toEqual(exposureOf(POSED, 0.4 * POSED.spin, POSED.spin * LIVE_EXPOSURE))
    })

    it('ends a loop where it began, with the wobble, the arcs, and the lightning in it', () => {
        const spec = { ...lookOf('NJ12').knobs, seed: 12 }
        for (const loop of [0.5, 2, 5, 20, 1000]) {
            const { turns } = loopOf(spec.spin, loop)
            const at = (phase: number) => flowAt(spec, phase * loop, phase * turns, turns / loop, { loop })
            for (const [first, last] of [[at(0), at(1)], [at(0.3), at(1.3)]] as const) {
                expect(last.bolts.seed).toBe(first.bolts.seed)
                expect(last.bursts).toHaveLength(6)
                // The light runs around a circle of cells, so its ends may sit on either side of the seam
                const circles = ({ flow, period, wave, drift, bolts }: typeof first) => [flow / period, wave.ripple / wave.period, drift / 2 / Math.PI, bolts.phase].flatMap((turn) => [Math.cos(2 * Math.PI * turn), Math.sin(2 * Math.PI * turn)])
                const numbers = (now: typeof first) => [
                    ...circles(now), ...now.sweep, now.sway, now.wave.pole, now.wave.pulse, ...now.wave.upper.flat(), ...now.wave.lower.flat(),
                    ...now.bursts.flatMap(({ light, start, span, height, half, age }) => light > 1e-6 ? [light, Math.cos(start), Math.sin(start), span, height, half, age] : [0]),
                ]
                numbers(last).forEach((value, i) => { expect(value).toBeCloseTo(numbers(first)[i]!, 5) })
            }
        }
    })

    it('holds a saved frame open for a share of its time, down to a frozen instant, or longer than it lasts', () => {
        const open = (shutter: number, frame: number) => openFor({ ...POSED, shutter }, frame)
        expect([0, 1, 2, 4].map((shutter) => open(shutter, 1 / 12))).toEqual([0, 1 / 48, 1 / 24, 1 / 12])
        expect(open(4, 1 / 90)).toBe(1 / 90)
        expect(open(12, 1 / 30)).toBe(1 / 20)
        expect(open(5, 1 / 12)).toBe(1 / 12)
        expect(loopExposure({ ...POSED, spin: 716, shutter: 0 }, 0.25, 5, 1 / 12)).toMatchObject({ samples: 1, whole: false })
    })

    it('keeps every swoosh with its beam, whatever the loop does to the spin and whichever way the clock runs', () => {
        for (const [spin, loop] of [[0.1, 2], [4.2, 5], [-4.2, 0.5], [4.2, undefined]] as const) {
            const spec = { ...lookOf('NJ12').knobs, seed: 12, spin }
            const rate = loop ? Math.abs(loopOf(spin, loop).turns) / loop : Math.abs(spin)
            const seen = [0, 0]
            for (let i = 0; i < 400; i += 1) for (const back of [false, true]) {
                const seconds = i / 400 * (loop ?? 20)
                const now = flowAt(spec, seconds, Math.sign(spin) * rate * seconds, rate, { loop, back })
                expect(now.trail).toBe(back ? -now.way : now.way)
                for (const { start, age, light } of now.bursts) if (light > 0) {
                    seen[+back]! += 1
                    const front = start + now.trail * now.rate * age - Math.atan2(-now.sweep[0], now.sweep[1])
                    expect(Math.cos(2 * front)).toBeCloseTo(-1, 6)
                }
            }
            expect(Math.min(...seen)).toBeGreaterThan(20)
        }
    })

    it('trails behind the way a hand turns it, through no trail at all, and changes sides at once under Rotation alone', () => {
        const trail = createTrail()
        const run = (frames: number, pace: number, hand: boolean, settled = true) => Array.from({ length: frames }, () => {
            trail.step(1 / 60, pace, hand, settled, true)
            return trail.value(true)
        })
        expect(trail.step(1 / 60, 1, false, true, false)).toBe(false)
        expect([trail.value(false), trail.value(true)]).toEqual([1, -1])
        const held = run(60, 0, true, false)
        expect(held.at(-1)).toBe(0)
        for (const [i, share] of held.entries()) expect(share).toBeGreaterThanOrEqual(held[i - 1] ?? -1)
        expect(run(60, 0.8, true, false).at(-1)).toBeCloseTo(0.8, 3)
        const back = [...run(5, -0.4, false, false), ...run(60, -1, false)]
        for (const [i, share] of back.entries()) expect(Math.abs(share - (back[i - 1] ?? 0.8))).toBeLessThan(0.35)
        expect([trail.value(true), trail.value(false)]).toEqual([-1, 1])
        run(3, 1, true, false)
        expect(trail.reset()).toBe(true)
        expect(trail.value(true)).toBe(-1)
        expect(trail.step(1 / 60, -0.2, false, false, true)).toBe(false)
    })

    it('shows the same swooshes on both sides of a turn that stops', () => {
        const spec = { ...lookOf('NJ12').knobs, seed: 12 }
        for (const back of [false, true]) {
            const now = flowAt(spec, 7.3, 7.3 * spec.spin, spec.spin, { open: 0, back, wake: 0 })
            expect(now.blur).toBe(0)
            expect(now.bursts.every(({ light }) => light === 0)).toBe(true)
        }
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
        expect(LOOK_NAMES).toHaveLength(11)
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

    it('spins seeds like real pulsars: mostly slow, some fast, and a few near the record', () => {
        const spins = Array.from({ length: 4000 }, (_, seed) => seededPulsar(seed).spin)
        const share = (low: number, high: number) => spins.filter((spin) => spin >= low && spin < high).length / spins.length
        expect(share(0.5, 10)).toBeGreaterThan(0.5)
        expect(share(10, 100)).toBeGreaterThan(0.15)
        expect(share(100, 1500)).toBeGreaterThan(0.01)
        expect(share(60, 1500)).toBeLessThan(0.08)
        expect(Math.max(...spins)).toBeLessThan(800)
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
