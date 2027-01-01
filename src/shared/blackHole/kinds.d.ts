export type KindId = 'hero' | 'quasar' | 'lil' | 'hungry' | 'quiet' | 'flat'
export type LookId = 'body' | 'banks' | 'threads' | 'flares' | 'spiral' | 'ringlets' | 'stream' | 'swirl'
/* disk: cold to hot. kelvin: the coldest and the hottest gas. jet: dark to bright. */
export interface Palette {
    readonly name: string
    readonly disk?: readonly string[]
    readonly kelvin?: readonly [number, number]
    readonly night: string
    readonly flash?: string
    readonly ring?: string
    readonly jet?: readonly string[]
}
/* Degrees */
export interface Pose { readonly tilt: number, readonly tip: number, readonly pivot: number }
/* Lengths are horizon radii. A loop is `cycles` cycles, and `orbit` is the inner edge's turns in one. */
export interface HoleSpec {
    readonly pose: Pose
    readonly spin: number
    readonly seed: number
    readonly size: number
    readonly speed: number
    readonly inner: number
    readonly outer: number
    readonly cycleSeconds: number
    /* Whole */
    readonly cycles: number
    readonly orbit: number
    readonly brightness: number
    readonly contrast: number
    readonly falloff: number
    /* At the inner edge, at the outer, and the power it falls by */
    readonly heat: readonly [number, number, number]
    /* How steeply the turn slows with radius; 1.5 is Kepler's law */
    readonly shear: number
    readonly twist: number
    /* Beaming's share of the color */
    readonly tint: number
    readonly beaming: number
    readonly ring: number
    readonly glow: number
    readonly arms: number
    readonly pitch: number
    readonly armTurns: number
    /* 0–4 */
    readonly spots: number
    readonly jetFlow: number
    readonly jetLight: number
    /* 0 is off */
    readonly jetLength: number
    /* Foot, flare, and the squared slope of the edge far out */
    readonly jetShape: readonly [number, number, number]
    readonly knots: number
}
export interface Kind extends HoleSpec {
    readonly name: string
    readonly look: LookId | null
    readonly fits?: Readonly<Partial<Record<LookId, Partial<HoleSpec>>>>
    readonly bend: boolean
    readonly palettes: Readonly<Record<string, Palette>>
}
export declare const KINDS: Readonly<Record<KindId, Kind>>
export declare const LOOKS: readonly LookId[]
export declare const specOf: (kind: KindId, look: LookId | null) => Omit<Kind, 'name' | 'palettes' | 'fits'>
export declare const LOOK_NAMES: Readonly<Record<LookId, string>>
