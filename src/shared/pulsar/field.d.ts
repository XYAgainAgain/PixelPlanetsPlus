import type { PulsarKnobs } from './spec.js'

/* Enough pieces for any knobs */
export declare const MOST_LINES: number
export declare const MOST_ARCS: number

type Seeded = PulsarKnobs & { readonly seed: number }
/* What createStrokes in strokes.js returns; points are x, y, z in turn, in the magnetic frame */
export interface StrokeSink {
    clear: () => void
    /* `rest` is the steady light, `sparks` the spark light, `start` the spark's place (0–1) at loop start, and `width` is in the points' units */
    add: (points: readonly number[], rest: number, sparks: number, start: number, width: number) => void
    send: () => void
}
export type Lay = (points: readonly number[], sparks: number, start: number, width: number) => void
/* The Lines, Coil, or Attractor field, and nothing for Plasma or Streamers. Slow, so rebuild it only when a knob or the seed changes. `lay` can bend each line first. */
export declare const buildField: (spec: Seeded, strokes: StrokeSink, lay?: Lay) => void
/* Rebuild every frame. `phase` is 0–1 over a loop, and `pulse` is the exposure's. */
export declare const buildArcs: (spec: Seeded, phase: number, pulse: number, strokes: StrokeSink) => void

/* For smooth 3D strokes: adds finer corners to each arc as it grows on screen, and gives it a random start. `pixels` is a body width in pixels. */
export declare const kinked: (strokes: StrokeSink, pixels: number) => StrokeSink
/* `most` for arcs that go through `kinked` */
export declare const MOST_KINKED: number
/* Twice as many points on the same curve, for field lines seen up close */
export declare const rounded: (points: readonly number[]) => number[]
