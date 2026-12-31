/* Plain data and types alone, because the first download reads them */
import type { StarTypeId } from '../settings'
import type { AnyChoice } from '../star/family'

export const STREAM_IDS = ['silk', 'clots', 'braid'] as const
export type StreamId = typeof STREAM_IDS[number]
export const NOVA_IDS = ['blast', 'bloom', 'plain', 'petals', 'knots'] as const
export type NovaId = typeof NOVA_IDS[number]

export const STORY_IDS = ['twins', 'giantDwarf', 'clash', 'spill', 'feeder'] as const
export type StoryId = typeof STORY_IDS[number]
export const REAL_IDS = ['algol', 'sirius', 'alphaCentauri', 'albireo', 'antares', 'mira', 'polaris', 'etaCarinae'] as const
export type RealId = typeof REAL_IDS[number]
export const isReal = (from: StoryId | RealId): from is RealId => (REAL_IDS as readonly string[]).includes(from)
export const SHAPE_IDS = ['pair', 'triple', 'eight'] as const
export type ShapeId = typeof SHAPE_IDS[number]

type Limits = readonly [min: number, max: number, step: number]
export const SYSTEM_LIMITS = {
    size: [0.17, 1, 0.01],
    distance: [0, 6, 0.01],
    // The orbit math needs it below 1
    eccentricity: [0, 0.6, 0.01],
    swing: [0, 359, 1],
    start: [0, 0.999, 0.001],
    stream: [0, 1, 0.01],
    shift: [0, 0.9999, 0.0001],
} as const satisfies Record<string, Limits>
/* A value that a link and a recipe can hold to the bit */
export const settle = (id: keyof typeof SYSTEM_LIMITS, value: number): number => {
    const [low, high, step] = SYSTEM_LIMITS[id]
    const units = Math.round(1 / step)
    return Math.round(Math.min(high, Math.max(low, value)) * units) / units + 0
}

/* Hand edits, as the sliders hold them. Absent, a star keeps what its seed and choice give. */
export type Hand = Partial<Record<'scale' | 'detail' | 'cover' | 'tilt' | 'tip' | 'pivot', number>>

export interface Body {
    readonly id: string
    readonly type: StarTypeId
    readonly seed: number
    readonly choice: AnyChoice
    // Solar units, to 5 digits
    readonly radius: number
    readonly mass: number
    // Hand-set width against the others; null squeezes the real radius
    readonly size: number | null
    // A center's id
    readonly circles: string
    readonly hand?: Hand
    // Painted by hand. Absent on the first star, whose colors are the planet's palette.
    readonly colors?: readonly string[]
    // Shares of a churn loop and of a turn that edits left it ahead of the clock
    readonly shift?: { readonly phase?: number, readonly spin?: number }
}
/* A shared center of mass: two members for a pair, three bodies for an eight */
export interface Center {
    readonly id: string
    // null for the one that everything circles
    readonly circles: string | null
    readonly shape: 'pair' | 'eight'
    // Semi-major axis; for an eight, the least gap between two stars
    readonly distance: number
    // 0 for a circle
    readonly eccentricity: number
    // Degrees around the plane where the second member is closest
    readonly swing: number
    // Share of an orbit done at phase 0, 0–1
    readonly start: number
    // Whole orbits in one loop; 1 on the outermost
    readonly laps: number
}
/* The planet's Tilt, Tip, and Pivot, which pose the whole orbit. Degrees, as on a star: Tip 0 is edge-on, 90 is face-on. */
export interface Pose { readonly tilt: number, readonly tip: number, readonly pivot: number }
/* The first body is the star of the planet's type and seed */
export interface System {
    // What cast it, which names its stars and keeps its links short
    readonly from: StoryId | RealId
    readonly bodies: readonly Body[]
    readonly centers: readonly Center[]
    // 0–1; null follows how full the donor is
    readonly stream: number | null
    // Absent means Silk
    readonly streamLook?: StreamId
    // Absent means Blast
    readonly novaLook?: NovaId
}
