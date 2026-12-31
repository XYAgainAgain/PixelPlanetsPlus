import { bubbly } from '../../../shared/star/corona/bubbly.js'
import { envelope } from '../../../shared/star/corona/envelope.js'
import { glow } from '../../../shared/star/corona/glow.js'
import { soot } from '../../../shared/star/corona/soot.js'
import { streamers } from '../../../shared/star/corona/streamers.js'
import type { CoronaShape } from '../../../shared/star/corona/types.js'
import { wind } from '../../../shared/star/corona/wind.js'
import type { CoronaStyle, StarKnobs } from '../spec'
import type { StarShared } from '../uniforms'
import { createBand, createCoronaKnobs, flattenTone } from './parts'

const SHAPES: Record<CoronaStyle, CoronaShape> = { Glow: glow, Streamers: streamers, Bubbly: bubbly, Wind: wind, Soot: soot, Envelope: envelope }

// Soot and envelopes hide their stars, and bubbles leave the edge bare, so a bright band would look out of place
const BARE: readonly CoronaStyle[] = ['Soot', 'Envelope', 'Bubbly']

export const createCorona = (u: StarShared, style: CoronaStyle) => {
    const knobs = createCoronaKnobs()
    const { style: shape, front: [from, to] } = SHAPES[style]
    const ink = flattenTone(u)
    return {
        behind: createBand(u, knobs, shape, false, null, null, ink, !BARE.includes(style)),
        front: createBand(u, knobs, shape, true, from, to, ink),
        knobs,
        write: ({ reach, strength }: Pick<StarKnobs, 'reach' | 'strength'>): void => {
            knobs.reach.value = Math.max(reach, 0.001)
            knobs.strength.value = strength
        },
    }
}
export type Corona = ReturnType<typeof createCorona>
