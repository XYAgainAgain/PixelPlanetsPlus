import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction

import { GIF_MAX_FRAMES_PER_SECOND, animationTiming, distributeGifDelays, generatePhaseSamples, loopsSeamlessly, playableGifTiming, timingProblem } from './timing'

describe('export timing', () => {
    it('times a unit of phase by what each played frame advances, and caps a GIF frame at its fastest delay', () => {
        const settings = { startPhase: 0, endPhase: 1, frameCount: 60, direction: 'forward', framesPerSecond: 12 } as const
        expect(animationTiming(settings)).toEqual({ loopSeconds: 5, frameSeconds: 1 / 12 })
        expect(animationTiming({ ...settings, direction: 'ping-pong' }).loopSeconds).toBeCloseTo(2.5, 12)
        expect(animationTiming({ ...settings, startPhase: 0.5, frameCount: 12 }).loopSeconds).toBeCloseTo(11 / 6, 12)
        expect(animationTiming({ ...settings, framesPerSecond: 60 }, true).frameSeconds).toBe(1 / GIF_MAX_FRAMES_PER_SECOND)
    })

    it('generates a forward full cycle without the loop-closing duplicate', () => {
        expect(generatePhaseSamples(0, 1, 4, 'forward')).toEqual([0, 0.25, 0.5, 0.75])
    })

    it('mirrors a forward full cycle in reverse', () => {
        expect(generatePhaseSamples(0, 1, 4, 'reverse')).toEqual([1, 0.75, 0.5, 0.25])
    })

    it('samples ping-pong turnaround endpoints once without a duplicated closing frame', () => {
        expect(generatePhaseSamples(0, 1, 6, 'ping-pong')).toEqual([0, 1 / 3, 2 / 3, 1, 2 / 3, 1 / 3])
    })

    it('rejects odd and too-small ping-pong frame counts', () => {
        expect(() => generatePhaseSamples(0, 1, 5, 'ping-pong')).toThrow('Ping-Pong requires an even frame count of at least 4.')
        expect(() => generatePhaseSamples(0, 1, 2, 'ping-pong')).toThrow('Ping-Pong requires an even frame count of at least 4.')
        expect(() => generatePhaseSamples(0, 1, 1, 'ping-pong')).toThrow('Ping-Pong requires an even frame count of at least 4.')
    })

    it('checks timing only for animated formats', () => {
        const pingPong = { startPhase: 0, endPhase: 1, frameCount: 5, direction: 'ping-pong' } as const
        for (const format of ['png', 'svg', 'scene-package'] as const) expect(timingProblem(format, pingPong)).toBe('')
        for (const format of ['gif', 'spritesheet', 'png-sequence'] as const) {
            expect(timingProblem(format, pingPong)).toBe('Ping-Pong requires an even frame count of at least 4.')
        }
        expect(timingProblem('gif', { ...pingPong, frameCount: 6 })).toBe('')
    })

    it('uses the requested endpoints for partial ranges', () => {
        expect(generatePhaseSamples(0.2, 0.6, 3, 'forward')).toEqual([0.2, 0.4, 0.6])
        expect(generatePhaseSamples(0.2, 0.6, 3, 'reverse')).toEqual([0.6, 0.4, 0.2])
    })

    it('marks only complete forward/reverse cycles and ping-pong as seamless', () => {
        expect(loopsSeamlessly(0, 1, 'forward')).toBe(true)
        expect(loopsSeamlessly(0, 1, 'reverse')).toBe(true)
        expect(loopsSeamlessly(0.2, 0.6, 'forward')).toBe(false)
        expect(loopsSeamlessly(0.2, 0.6, 'reverse')).toBe(false)
        expect(loopsSeamlessly(0.2, 0.6, 'ping-pong')).toBe(true)
    })

    it('distributes 12 FPS over 60 frames as exactly 500 centiseconds', () => {
        const delays = distributeGifDelays(12, 60)
        expect(delays).toHaveLength(60)
        expect(delays.reduce((sum, delay) => sum + delay, 0)).toBe(500)
    })

    it.each([
        [7, 13, 186],
        [24, 17, 71],
        [1, 1, 100],
    ])('preserves duration at awkward rate %d FPS and %d frames', (fps, frameCount, total) => {
        const delays = distributeGifDelays(fps, frameCount)
        expect(delays.reduce((sum, delay) => sum + delay, 0)).toBe(total)
    })

    it('never writes a GIF delay under 2 centiseconds, and plays faster rates at the cap', () => {
        for (let fps = 1; fps <= 100; fps += 1) {
            expect(Math.min(...distributeGifDelays(fps, 60))).toBeGreaterThanOrEqual(2)
        }
        expect(distributeGifDelays(100, 10)).toEqual(distributeGifDelays(GIF_MAX_FRAMES_PER_SECOND, 10))
        expect(distributeGifDelays(51, 10)).toEqual(Array(10).fill(2))
    })

    it('brings a fast GIF recipe to 50 fps with a frame count its direction accepts', () => {
        expect(playableGifTiming(6, 100, 'ping-pong')).toEqual({ frameCount: 4, framesPerSecond: 50 })
        expect(playableGifTiming(14, 100, 'ping-pong')).toEqual({ frameCount: 8, framesPerSecond: 50 })
        expect(playableGifTiming(500, 100, 'forward')).toEqual({ frameCount: 250, framesPerSecond: 50 })
        expect(playableGifTiming(1, 100, 'reverse')).toEqual({ frameCount: 1, framesPerSecond: 50 })
        expect(playableGifTiming(60, 12, 'ping-pong')).toEqual({ frameCount: 60, framesPerSecond: 12 })
        for (let frames = 4; frames <= 40; frames += 2) {
            const { frameCount } = playableGifTiming(frames, 97, 'ping-pong')
            expect(timingProblem('gif', { startPhase: 0, endPhase: 1, frameCount, direction: 'ping-pong' })).toBe('')
        }
    })

    it('returns deterministic delay distributions', () => {
        expect(distributeGifDelays(7, 13)).toEqual(distributeGifDelays(7, 13))
    })
})
