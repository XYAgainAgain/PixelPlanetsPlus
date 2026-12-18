import { expect, it } from 'vitest'
import { convertSeed } from '../../rng'
import { lavaCover, lavaCutoff } from './lavaWorld'

it('finds a usable lava cutoff for every kind of seed at the ends of Scale and Detail', () => {
    for (const seed of [0, 1, 42, 333, 999, 1000, 48271, 20260101]) {
        for (const size of [30.303, 10, 3.3333]) {
            for (const octaves of [2, 4, 7]) {
                const cutoff = lavaCutoff(convertSeed(seed), size, octaves, (2 ** -octaves - 2 ** -4) / 2, lavaCover(seed))
                expect(cutoff).toBeGreaterThan(0.1)
                expect(cutoff).toBeLessThan(0.9)
            }
        }
    }
})
