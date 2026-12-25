import { expect, it } from 'vitest'
import { CAP_KINDS, type CapKind, type Growth } from '../planets/fungalSpec'
import { plant } from './plant'

const TRIO = ['toadstool', 'cup', 'coral'] as const
const print = (seed: number, growth: Growth, kinds: readonly CapKind[]) => plant(seed, { growth, kinds }).map(({ at, lean, size, birth, spin, travel }) =>
    [...at, ...lean, size, birth, spin, travel].map((value) => value.toFixed(9)).join()).join('|')

it('keeps every sprout of a seed where shared worlds have it', () => {
    const hashOf = (text: string): number => [...text].reduce((hash, char) => Math.imul(hash, 31) + char.charCodeAt(0) | 0, 0)
    expect(([[1, 'mixed'], [2 ** 40 + 7, 'mixed'], [7, 'meadow'], [149_804, 'groves']] as const).map(([seed, growth]) => {
        const crop = plant(seed, { growth, kinds: TRIO })
        return [crop.length, hashOf(print(seed, growth, TRIO)), hashOf(crop.map(({ slot }) => slot).join(''))]
    })).toMatchInlineSnapshot(`
      [
        [
          82,
          -793867920,
          1615861661,
        ],
        [
          95,
          1395262618,
          2000524143,
        ],
        [
          279,
          363969779,
          2010539169,
        ],
        [
          66,
          514911989,
          804190276,
        ],
      ]
    `)
})

it('moves no sprout for another kind', () => {
    for (const growth of ['mixed', 'meadow', 'groves'] as const) {
        const crops = [['hat'], ['enoki', 'puffball'], TRIO].map((kinds) => print(7, growth, kinds as readonly CapKind[]))
        expect(new Set(crops).size).toBe(1)
    }
})

it('shows every kind from every side', () => {
    for (const growth of ['mixed', 'meadow', 'groves'] as const) for (const seed of [1, 2, 3, 4, 5]) {
        const kinds = CAP_KINDS.slice(seed, seed + 3)
        const crop = plant(seed, { growth, kinds })
        for (const axis of [0, 1, 2]) for (const side of [-1, 1]) {
            const seen = crop.filter(({ at }) => at[axis]! * side > 0)
            for (const slot of kinds.keys()) expect(seen.filter((sprout) => sprout.slot === slot).length / seen.length).toBeGreaterThan(0.15)
        }
    }
})
