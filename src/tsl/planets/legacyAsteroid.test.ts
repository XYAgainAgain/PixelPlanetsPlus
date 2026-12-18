import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
import { DEFAULT_KNOBS } from '../knobs'
import { createLegacyAsteroid } from './legacyAsteroid'

describe('legacy asteroid size guard', () => {
    it('lifts a rock the knobs would sink, and none at the defaults', () => {
        const { uniforms, settle } = createLegacyAsteroid(47)
        settle()
        expect(uniforms.asteroid.lift.value).toBe(0)
        uniforms.tuning.set({ ...DEFAULT_KNOBS, scale: 3, detail: -2 }, true)
        settle()
        expect(uniforms.asteroid.lift.value).toBeGreaterThan(0)
    })
})
