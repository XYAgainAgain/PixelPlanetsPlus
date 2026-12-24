import { DEFAULT_PULSAR, EYE, type PulsarKnobs } from '../pulsar/spec'
import { ballOf } from '../star/frame'
import type { DeadStar } from './spec'

// A fixed Pulsar Field, so no slider rerolls the loops
const FULL = 0.5
// Over the field's radius
export const STRAY = 1.15
/* Lengths are shares of Pixels */
export const fieldShape = ({ seed, knobs: { size, field } }: DeadStar): PulsarKnobs & { readonly seed: number } => ({
    ...DEFAULT_PULSAR, seed, style: 'lines', field: FULL, star: size / 2, size: Math.max(size * 0.95, 0.31 + 0.15 * field), thickness: 0.1, twist: 0.8,
})
const fieldReach = (star: DeadStar): number => {
    if (star.kind !== 'magnetar' || star.knobs.field === 0) return 0
    const far = fieldShape(star).size * STRAY
    return 2 * far / Math.sqrt(1 - (far / EYE) ** 2)
}

export const deadReach = (star: DeadStar, pixels: number, shows: (node: string) => boolean = () => true): number => {
    const size = ballOf(star.knobs.size, pixels) / pixels
    return Math.max(shows('Glow') ? size + star.knobs.reach : size, shows('Field') ? fieldReach(star) : 0)
}
