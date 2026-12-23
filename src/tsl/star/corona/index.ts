import { bubbly } from './bubbly'
import { envelope } from './envelope'
import { glow } from './glow'
import { createBand, createCoronaKnobs, type Style } from './parts'
import { soot } from './soot'
import { streamers } from './streamers'
import { wind } from './wind'
import type { CoronaStyle, StarKnobs } from '../spec'
import type { StarShared } from '../uniforms'

/* `front`: star radii above the edge; null is the full reach */
const STYLES: Record<CoronaStyle, { style: Style, front: [number, number | null] }> = {
    Glow: { style: glow, front: [-0.12, 0.004] },
    Streamers: { style: streamers, front: [-0.12, 0.004] },
    Bubbly: { style: bubbly, front: [-0.35, null] },
    Wind: { style: wind, front: [-0.16, 0.004] },
    Soot: { style: soot, front: [-1.001, null] },
    Envelope: { style: envelope, front: [-1.001, 0] },
}

export const createCorona = (u: StarShared, style: CoronaStyle) => {
    const knobs = createCoronaKnobs()
    const { style: paint, front: [from, to] } = STYLES[style]
    const behind = createBand(u, knobs, paint, false, null, null)
    const front = createBand(u, knobs, paint, true, from, to)
    return {
        behind,
        front,
        knobs,
        write: ({ reach, strength }: Pick<StarKnobs, 'reach' | 'strength'>): void => {
            knobs.reach.value = Math.max(reach, 0.001)
            knobs.strength.value = strength
        },
    }
}
export type Corona = ReturnType<typeof createCorona>
