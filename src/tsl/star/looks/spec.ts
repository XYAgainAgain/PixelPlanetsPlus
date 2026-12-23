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

/* For stars so coarse that one cell can fill the disc */
interface Tuning { readonly cells: number, readonly heat: number }
const PLAIN: Tuning = { cells: 1, heat: 0 }
const FEW: Readonly<Partial<Record<string, Tuning>>> = {
    mommyship: { cells: 1.15, heat: 0.08 },
    curls: { cells: 1.45, heat: 0 },
    pebbles: { cells: 1, heat: -0.02 },
    jetStreams: { cells: 1.2, heat: 0.03 },
    taffy: { cells: 1.7, heat: 0.02 },
} satisfies Partial<Record<LookId, Tuning>>
// Cells per star radius where the tuning starts, and where it is full
const FEW_FROM = 3
const FEW_FULL = 1.8
export const tuningFor = (first: string, second: string | null, mix: number, cells: number): Tuning => {
    const few = Math.min(1, Math.max(0, (FEW_FROM - cells) / (FEW_FROM - FEW_FULL)))
    const [a, b] = [FEW[first] ?? PLAIN, second ? FEW[second] ?? PLAIN : PLAIN]
    const share = second ? mix : 0
    const blended = (key: keyof Tuning): number => PLAIN[key] + (a[key] + (b[key] - a[key]) * share - PLAIN[key]) * few
    return { cells: blended('cells'), heat: blended('heat') }
}
