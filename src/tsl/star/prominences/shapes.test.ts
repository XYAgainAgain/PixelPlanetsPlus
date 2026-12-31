import { expect, test } from 'vitest'
import { rollEruption, type Eruption } from './growth'
import { KNOT, drawEruption } from '../../../shared/star/prominences/shapes.js'

const knotsOf = (eruption: Eruption, clock: number, fade: number): Map<number, Float32Array> => {
    const parts = new Map<number, Float32Array>()
    drawEruption(eruption, clock, 0.9, ({ salt, knots, count }) => { parts.set(salt, knots.slice(0, count * KNOT)) }, fade)
    return parts
}
test.each<[string, (t: number) => readonly [clock: number, fade: number]]>([
    ['its clock runs', (t: number) => [t, 0]],
    ['it fades from the middle', (t: number) => [0.6, t]],
    ['it fades from its swell', (t: number) => [0.3, t]],
])('no part of an eruption jumps, or comes or goes while hot, as %s', (_, at) => {
    for (const salt of [5001, 6010, 9137]) {
        const eruption = rollEruption([0.6, 0.3, 0.74], 0.5, salt, 1)
        let before = knotsOf(eruption, ...at(0.001))
        for (let step = 2; step < 1000; step += 1) {
            const now = knotsOf(eruption, ...at(step / 1000))
            for (const part of new Set([...before.keys(), ...now.keys()])) {
                const [a, b] = [before.get(part), now.get(part)]
                let [heat, move] = [0, 0]
                for (let i = 0; i < (a ?? b)!.length; i += KNOT) {
                    const [was, is] = [a, b].map((knots) => (knots && knots[i + 3]! > 0 ? knots.subarray(i, i + KNOT) : null))
                    if (was && is) move = Math.max(move, Math.hypot(was[0]! - is[0]!, was[1]! - is[1]!, was[2]! - is[2]!))
                    else heat = Math.max(heat, (was ?? is)?.[4] ?? 0)
                }
                expect(heat).toBeLessThan(0.05)
                expect(move).toBeLessThan(0.01)
            }
            before = now
        }
    }
})
