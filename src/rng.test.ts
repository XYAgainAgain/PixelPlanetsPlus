import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
import { convertSeed } from './rng'

describe('noise seeds', () => {
    it('keeps Godot\'s set_seed under 1,000, with seed 0 reading as 1', () => {
        expect(convertSeed(1)).toEqual([0.01, 12.9898, 78.233])
        expect(convertSeed(999)).toEqual([9.99, 12.9898, 78.233])
        expect(convertSeed(0)).toEqual(convertSeed(1))
    })

    it('never repeats past 1,000', () => {
        const seeds = Array.from({ length: 20_000 }, (_, index) => 1000 + index * 50)
        expect(new Set(seeds.map((seed) => convertSeed(seed).join())).size).toBe(seeds.length)
        expect(convertSeed(1001)).toEqual(convertSeed(1001))
        expect(convertSeed(1000)).not.toEqual(convertSeed(1000 + 2 ** 32))
    })
})
