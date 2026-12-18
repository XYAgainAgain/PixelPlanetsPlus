import { expect, it } from 'vitest'
import { landForSeed, landShares } from './evaporite'

it('leaves no side of any evaporite world bare, flooded, or all highland', () => {
    for (let seed = 0; seed < 300; seed++) {
        for (const { brine, land } of landShares(landForSeed(seed))) {
            expect(brine + land).toBeGreaterThan(0.18)
            expect(brine).toBeLessThan(0.55)
            expect(land).toBeLessThan(0.6)
        }
    }
})
