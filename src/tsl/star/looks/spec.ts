import { deriveSeed } from '../../../rng'
import type { KindId, Star } from '../spec'

export const LOOKS = [
    { id: 'mommyship', label: 'Mommyship' },
    { id: 'marble', label: 'Marble' },
    { id: 'chunky', label: 'Chunky' },
    { id: 'pebbles', label: 'Pebbles' },
    { id: 'curls', label: 'Curls' },
    { id: 'jetStreams', label: 'Jet Streams' },
    { id: 'taffy', label: 'Taffy' },
    { id: 'cyclone', label: 'Cyclone' },
    { id: 'cloudDeck', label: 'Cloud Deck' },
] as const satisfies readonly { id: string, label: string }[]
export type LookId = typeof LOOKS[number]['id']
export const LOOK_IDS = LOOKS.map(({ id }) => id)

/* Chosen by seed, never by temperature, so that slider only glides */
const WORN: Readonly<Record<KindId | 'giant', readonly LookId[]>> = {
    normal: ['mommyship', 'marble'],
    giant: ['curls', 'cyclone', 'taffy', 'curls', 'mommyship', 'taffy', 'chunky', 'pebbles', 'mommyship'],
    brownDwarf: ['cloudDeck', 'cloudDeck', 'jetStreams'],
    wolfRayet: ['curls', 'cyclone'],
    carbon: ['curls', 'cyclone', 'taffy', 'mommyship', 'chunky'],
    baby: ['marble', 'curls'],
    fastSpinner: ['mommyship', 'taffy'],
}
const GIANT = 0.3
export const lookByKind = ({ kind, luminosity, seed }: Pick<Star, 'kind' | 'luminosity' | 'seed'>): LookId => {
    const list = WORN[kind === 'normal' && luminosity >= GIANT ? 'giant' : kind]
    return list[deriveSeed(seed, 58) % list.length]!
}

export { tuningFor } from '../../../shared/star/numbers.js'
