import { describe, expect, it } from 'vitest'
import type { HoleUniforms } from '../../shared/blackHole/blackHole.js'
import { setPhase } from '../../shared/blackHole/spec.js'
import { SHADOW, tracePath } from '../../shared/blackHole/table.js'
import { HOLE_PRESETS, HOLE_RANGES, holeOf, holeReach, seededHole, specFor } from './choice'

const clockOf = (hole: Parameters<typeof specFor>[0], phase: number): number[] => {
    const values: number[][] = []
    const scalar = () => { const at = values.push([]) - 1; return { set value(next: number) { values[at] = [next] } } }
    const vector = () => { const at = values.push([]) - 1; return { value: { set: (...next: number[]) => { values[at] = next } } } }
    const u = { phase: scalar(), ages: vector(), weights: vector(), armPhase: scalar(), jetFlow: scalar(), spots: [vector(), vector(), vector(), vector()] }
    setPhase(u as unknown as HoleUniforms, specFor(hole, 7), phase)
    return values.flat()
}

describe('black hole', () => {
    it('bends light as the exact path does', () => {
        // Radians, from the series in 1 ÷ b for a horizon radius of 1
        const exact = (b: number): number => 2 / b + 15 * Math.PI / 16 / b ** 2 + 16 / 3 / b ** 3 + 3465 * Math.PI / 1024 / b ** 4
        for (const b of [60, 200]) expect(tracePath(b, Math.PI / 4000, 12_000).bend).toBeCloseTo(exact(b), 5)
        const falls = (b: number): boolean => tracePath(b, Math.PI / 4000, 16_000).v.at(-1)! > 1
        expect([falls(SHADOW - 1e-4), falls(SHADOW + 1e-4)]).toEqual([true, false])
    })

    it('closes its loop at every setting', () => {
        const holes = [...HOLE_PRESETS.map(({ hole }) => hole), ...Array.from({ length: 60 }, (_, seed) => seededHole(seed).hole)]
        for (const hole of holes) for (const turns of [1, 999, -1]) clockOf(hole, turns).forEach((value, i) => { expect(value).toBeCloseTo(clockOf(hole, 0)[i]!, 6) })
    })

    it('rolls inside its limits and its frame', () => {
        for (let seed = 0; seed < 2000; seed += 1) {
            const { colors, pose } = seededHole(seed)
            const hole = holeOf(seed, undefined)
            for (const [key, [low, high]] of Object.entries(HOLE_RANGES)) {
                const value = hole[key as keyof typeof HOLE_RANGES]
                expect(value >= low && value <= high, `${seed} ${key} ${value}`).toBe(true)
            }
            expect(Math.abs(pose.tip)).toBeLessThanOrEqual(90)
            expect(colors.join('')).toMatch(/^(#[0-9a-f]{6}){14}$/)
            expect(holeReach({ ...hole, jetsOn: false })).toBeLessThan(0.75)
        }
    })
})
