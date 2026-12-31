import type { UniformNode, Vector3 } from 'three/webgpu'
import type { StarEntry } from '../surface.js'

/* A star in star-looks.json, with all 12 of its colors; see tones.d.ts for their order */
export interface CoronaEntry extends StarEntry {
    readonly corona: {
        /* A corona's export with a capital, such as Glow */
        readonly style: string
        /* Star radii above the edge */
        readonly reach: number
        /* 0–1 */
        readonly strength: number
        /* 0–1, and flare size: `activity` and `scale` of ProminenceKnobs */
        readonly activity: number
        readonly flares: number
    }
}
export declare const clockOf: (entry: Pick<StarEntry, 'settings' | 'pose'>, phase: number, turning?: number) => {
    /* −`pulse` to `pulse` */
    readonly beat: number
    /* Multiplies the star's size */
    readonly swell: number
    /* Churn cycles, 0–1 */
    readonly time: number
    /* Radians around the poles */
    readonly turn: number
}
/* Writes #rrggbb values as they are. It skips the array that it wrote last, so pass a new one after a change. */
export declare const writeColors: (colors: readonly UniformNode<'vec3', Vector3>[], hexes: readonly string[]) => void
