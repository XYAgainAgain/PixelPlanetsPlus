import type { PulsarKnobs, PulsarSpec } from './spec.js'

export type V3 = readonly [number, number, number]
type Frame = readonly [V3, V3, V3]
/* The x, y, and z axes of each frame, in view space, or in the star's frame when the host passes an eye */
export interface Pose {
    // y runs through the magnetic poles
    magnetic: Frame
    // y is the spin axis
    star: Frame
}
export interface Exposure {
    // At the edges between samples, so one more than `samples`
    poses: Pose[]
    samples: number
    // Both 0–1, averaged over the exposure
    pulse: number
    flare: number
    // True when the exposure covers a whole turn
    whole: boolean
}

/* The most samples in one exposure */
export declare const MOST_SAMPLES: number
/* Seconds; `shutter` at its default of 4 */
export declare const LIVE_EXPOSURE: number
/* Steps of `shutter` in a second */
export declare const SHUTTER: number
/* Seconds; the length PPP's live loops aim for. A host's phase is its clock ÷ loopOf(spin, LIVE_LOOP).seconds. */
export declare const LIVE_LOOP: number
/* Seconds in a turn under reduced motion */
export declare const CALM_LOOP: number
/* For a viewer who asked for reduced motion */
export declare const calmed: <T extends PulsarKnobs>(spec: T) => T
/* Whole turns per loop, so it closes; a spin too slow for one stretches `seconds` to one turn */
export declare const loopOf: (hertz: number, seconds: number) => { turns: number, seconds: number }

/* The unit vector from the star to the camera, in the star's frame: y is the spin axis, before any spin. With it, the poses
   come in that frame, and Tip and Roll are the mesh's job. Without it, the camera is on +z, and the poses come in view space. */
export type Eye = V3
/* `turn` counts turns since the start, and `open` is the turns made while the frame is open */
export declare const exposureOf: (spec: PulsarSpec, turn: number, open: number, eye?: Eye) => Exposure
/* Seconds that a frame of `frame` seconds stays open. A `shutter` of 4 is the whole frame, less is a share of it, and 0 is frozen. More is 240ths of a second, or the whole frame where that is longer. */
export declare const openFor: (spec: PulsarKnobs, frame: number) => number
/* One unit of `phase` plays in `seconds`, and each frame in `frame` seconds */
export declare const loopExposure: (spec: PulsarSpec, phase: number, seconds: number, frame: number, eye?: Eye) => Exposure
/* The view after `seconds`, open for the `shutter` knob */
export declare const liveExposure: (spec: PulsarSpec, seconds: number, eye?: Eye) => Exposure
