import { expect, it } from 'vitest'
import { keepPlace } from './motion'
import { loopOf } from './spec'

const apart = (a: number, b: number): number => Math.abs(a - b - Math.round(a - b))

it('keeps the turn and the churn when the loop changes', () => {
    const loops = [[1.5, 4], [-3, 4], [0, 4], [6, 11], [0.4, 1.2]].map(([rotation, churn]) => loopOf({ rotation: rotation!, churn: churn! }))
    for (const before of loops) for (const after of loops) for (const phase of [0, 0.13, 0.5, 0.97]) {
        const next = keepPlace(before, after, { phase, spin: 0.3 })
        expect(apart(next.spin + after.turns * next.phase, 0.3 + before.turns * phase)).toBeLessThan(1e-9)
        expect(apart(next.phase * after.churns, phase * before.churns)).toBeLessThan(1e-9)
    }
})
