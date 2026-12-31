import type { Node } from 'three/webgpu'
import type { QuakeUniforms } from './quakes.js'
import type { CrystalInk, Ink } from './types.js'

export interface HeatKnobs {
    /* 0–1.4 */
    contrast: Node<'float'>
    /* Heat to add, −0.5 to 0.5 */
    warmth: Node<'float'>
    /* 0–1, how much the edge darkens */
    limb: Node<'float'>
    /* As in seenPoint(). Above 1 it lights a thin rim, even on a mesh that does not bend. */
    bend: Node<'float'>
}
export interface DwarfKnobs extends HeatKnobs {
    /* 0–1, the strength of the ripples */
    ripples: Node<'float'>
    /* 0–1, the share of the star that wears the second palette */
    twoFaced: Node<'float'>
    /* 0–1, how much rubble has streaked the ground */
    scars: Node<'float'>
}

interface Seen {
    /* As in DeadLook */
    direction: Node<'vec3'>
    /* The cosine between the ground and the eye: 1 mid-disc, 0 at the edge. From seenPoint(), or the dot product of the normal and the view on a mesh. */
    facing: Node<'float'>
    samples: Node<'float'>
}
/* A look with everything but the direction filled in */
export type Read<Out extends Ink = Ink> = (at: Node<'vec3'>) => Out

/* Smooth and not clamped, from just before the palette step.
   PPP's ramp has 6 steps, and it picks step (1 − heat) × 6 + dark × 2. A smooth ramp reads heat − dark ÷ 3. */
export interface HeatReading {
    /* About 0–1 */
    readonly heat: Node<'float'>
    /* As in Ink */
    readonly dark: Node<'float'>
    /* As in Ink. It lies over the heat: PPP draws the crack color from 0.25 and white-hot from 0.75. */
    readonly line: Node<'float'>
}
export interface DwarfReading extends HeatReading {
    /* Lies over all the rest, lines too. PPP draws the ramp's darkest third from 0.5 and the scar color from 1.1. */
    readonly soot: Node<'float'>
    /* The second palette's share, 0 or 1 without `soft` */
    readonly face: Node<'float'>
}

/* Call both inside the host's Fn */
export declare const dwarfHeat: (star: Seen & {
    /* As in DeadLook */
    seed: Node<'uint'>
    ripples?: Read | null
    quakes?: QuakeUniforms | null
    /* For a star without a pixel grid */
    soft?: boolean
} & (
    | { knobs: DwarfKnobs, crystal?: null }
    /* `grown` is the crystal's */
    | { knobs: DwarfKnobs & { grown: Node<'float'> }, crystal: Read<CrystalInk> }
)) => DwarfReading
export declare const neutronHeat: (star: Seen & {
    knobs: HeatKnobs
    look: Read
    /* Leave out for a magnetar, whose crust draws them */
    quakes?: QuakeUniforms | null
}) => HeatReading
