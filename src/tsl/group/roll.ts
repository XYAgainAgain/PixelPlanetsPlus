import { createRng, deriveSeed } from '../../rng'
import { STORY_IDS, type ShapeId, type StoryId } from './system'

const GROUP_ODDS = {
    // Of all seeds, the trinaries included
    company: 1 / 8,
    trinary: 1 / 40,
    // Of the trinaries
    eight: 1 / 4,
} as const
/* null for a seed whose star is alone */
export const rollGroup = (seed: number): { readonly shape: ShapeId, readonly story: StoryId } | null => {
    const next = createRng(deriveSeed(seed, 200)).next
    const roll = next()
    if (roll >= GROUP_ODDS.company) return null
    const shape = roll >= GROUP_ODDS.trinary ? 'pair' : next() < GROUP_ODDS.eight ? 'eight' : 'triple'
    return { shape, story: STORY_IDS[Math.floor(next() * STORY_IDS.length)]! }
}
