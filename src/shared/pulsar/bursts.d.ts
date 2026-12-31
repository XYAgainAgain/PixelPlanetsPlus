import type { PulsarKnobs } from './spec.js'

export interface Burst {
    /* Radians: the heading where it lights up, atan2(z, x), and how far it whips from there, the way that flowAt's `trail` says */
    start: number
    span: number
    /* Radians around the field's tube, where π is the equator, and half of its width */
    height: number
    half: number
    /* Seconds since it lit up */
    age: number
    /* About 0.6–1.1 at the usual `sweepLight`, or 0 when the lane rests */
    light: number
}
/* The most that burstsAt returns */
export declare const MOST_BURSTS: number
/* The arcs that whip around the outer field at one moment of any clock. `turn` is the beams' turn at that moment. With `loop`, they repeat after that many seconds.
   `back` is for a clock that runs backward: the fronts keep their places, and their light trails on the other side. */
export declare const burstsAt: (
    seconds: number, turn: number, spec: Pick<PulsarKnobs, 'spin' | 'sweeps' | 'sweepWidth' | 'sweepLight'> & { readonly seed: number }, loop?: number, back?: boolean,
) => Burst[]
