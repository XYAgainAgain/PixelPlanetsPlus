/* Lengths in the pulsar files are body widths, which are PPP's Pixels, unless marked. A host scales its group to turn them into world units. */
export type StyleId = 'plasma' | 'lines' | 'coil' | 'attractor' | 'streamers'
export declare const STYLES: Readonly<Record<StyleId, { readonly label: string, readonly about: string }>>
export declare const STYLE_IDS: StyleId[]
export type BeamId = 'cones' | 'hourglass'
export declare const BEAMS: Readonly<Record<BeamId, { readonly label: string, readonly about: string }>>
export declare const BEAM_IDS: BeamId[]

/* #rrggbb, one per SLOTS name */
export type Colors = readonly string[]
export declare const SLOTS: readonly string[]

export interface PulsarKnobs {
    readonly style: StyleId
    readonly beams: BeamId
    // Hz
    readonly spin: number
    // Degrees, spin axis to magnetic axis
    readonly lean: number
    readonly field: number
    // Outer radius of the field
    readonly size: number
    readonly thickness: number
    readonly twist: number
    readonly arcs: number
    // Degrees across the cone
    readonly beamWidth: number
    readonly beamLength: number
    readonly grain: number
    // Radius
    readonly star: number
    readonly pulse: number
    // For the hourglass: 0 for its two beams alone, 1 for an even glow alone
    readonly glow: number
    // 1 is the strength and the speed in Mommyship's galaxy
    readonly wobble: number
    readonly wobbleSpeed: number
    // How many sets of arcs whip around the field
    readonly sweeps: number
    readonly sweepWidth: number
    readonly sweepLight: number
    // Motion blur, in 240ths of a second; see openFor in motion.d.ts
    readonly shutter: number
}
export type NumberKnob = Exclude<keyof PulsarKnobs, 'style' | 'beams'>

/* Degrees: tip leans the spin axis toward the viewer, then roll turns the picture */
export interface PulsarPose {
    readonly tip: number
    readonly roll: number
    readonly pivot: number
}
export type PulsarSpec = PulsarKnobs & PulsarPose
export declare const UPRIGHT: PulsarPose

/* Min, max, and slider step */
export declare const RANGES: Readonly<Record<NumberKnob, readonly [number, number, number]>>
export declare const NUMBER_KNOBS: NumberKnob[]
/* Steps per unit that a link can store */
export declare const UNITS: Readonly<Record<NumberKnob, number>>
export declare const snapKnob: (key: NumberKnob, value: number) => number
/* From the star's center to a beam's tip */
export declare const beamLengthOf: (spec: PulsarKnobs) => number
export interface BeamShape {
    // The star's radius; the cone starts at 0.9 of it
    star: number
    // From the star's center to the tip
    length: number
    // The cone's radius where it starts, and how much wider it gets per unit of length
    foot: number
    spread: number
}
export declare const beamShapeOf: (spec: PulsarKnobs) => BeamShape
/* A slider position, 0–1000, to Hz and back */
export declare const hertzAt: (position: number) => number
export declare const spinPosition: (hertz: number) => number
/* The field's torus: the radius of its ring, and of its tube */
export declare const tubeOf: (spec: Pick<PulsarKnobs, 'size' | 'thickness'>) => { ring: number, tube: number }

/* Hues in degrees; `vivid` scales the chroma, 0 for greys */
export declare const schemeOf: (star: number, beam: number, field: number, vivid?: number) => Colors
export type ColorSetId = 'lighthouse' | 'stormglass' | 'magnetar' | 'aurora' | 'candy' | 'ember' | 'absinthe' | 'ghost' | 'nj12'
export declare const COLOR_SETS: Readonly<Record<ColorSetId, { readonly label: string, readonly colors: Colors }>>
/* `next` returns 0–1 */
export declare const randomScheme: (next: () => number) => Colors
export declare const seededColors: (seed: number) => Colors

export declare const DEFAULT_PULSAR: PulsarKnobs
export type LookName = 'Average Pulsar' | 'Lighthouse' | 'NJ12' | 'Down the Barrel' | 'Magnetar' | 'Night Light' | 'Tesla Coil'
    | 'Strange Attractor' | 'Grey Ghost' | 'Sideways Siren' | 'Millisecond Pulsar'
export declare const LOOK_NAMES: LookName[]
export interface PulsarLook {
    readonly seed: number
    readonly colors: Colors
    readonly knobs: PulsarKnobs
    // Degrees
    readonly tip: number
    readonly roll: number
}
export declare const lookOf: (name: LookName) => PulsarLook
export declare const seededPulsarLook: (seed: number) => Omit<PulsarLook, 'seed' | 'colors'>
export declare const seededPulsar: (seed: number) => PulsarKnobs
export declare const samePulsar: (a: PulsarKnobs, b: PulsarKnobs) => boolean
export declare const flares: (spec: Pick<PulsarKnobs, 'beams'>) => boolean
/* Whether it wears any part that moves on the hourglass's clock */
export declare const hasFlow: (spec: Pick<PulsarKnobs, 'beams' | 'style' | 'sweeps'>) => boolean
