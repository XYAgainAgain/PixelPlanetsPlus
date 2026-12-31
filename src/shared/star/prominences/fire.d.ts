import type { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, UniformNode } from 'three/webgpu'
import type { Point, ProminenceKnobs } from './growth.js'

export declare const MOST_LAUNCHED: number

type Knob = UniformNode<'float', number>
/* createFire() sets all of them but `rim` and `face` */
export interface FireKnobs {
    // Whole laps of plasma per loop
    laps: Knob
    // Noise cells per star radius
    grain: Knob
    // On the disc, 0 at the edge and 1 in the middle: an arch below `rim`, a dark ribbon above `face`
    rim: Knob
    face: Knob
    // Darkness of the ribbons on the face, 0–1
    ribbon: Knob
    // 0 ends a flare in the deep color, 1 dithers it away through the lighter one
    soft: Knob
    // 0 is fine strands, 1 is heavy ropes
    thickness: Knob
}
export declare const createFireKnobs: () => FireKnobs

/* From the host's three.js */
export interface FireClasses {
    BufferAttribute: typeof BufferAttribute
    InstancedBufferAttribute: typeof InstancedBufferAttribute
    InstancedBufferGeometry: typeof InstancedBufferGeometry
    InstancedInterleavedBuffer: typeof InstancedInterleavedBuffer
    InterleavedBufferAttribute: typeof InterleavedBufferAttribute
}
interface Rgb { readonly x: number, readonly y: number, readonly z: number }

/* One star's flames, arches, ribbons, and eruptions */
export interface Fire {
    // Flames and small arches
    cards: InstancedBufferGeometry
    // Eruptions seen from the side, and dark ribbons
    ropes: InstancedBufferGeometry
    // Eruptions that come at the eye
    bursts: InstancedBufferGeometry
    /* On a new seed or knob, not every frame */
    write: (knobs: ProminenceKnobs) => void
    /* Aims slot 0–5 at a point on the unit sphere, in the star's frame; `update` drives its clock */
    launch: (at: Point, slot?: number) => number
    /* `roll` is 0–1 */
    activeSpot: (roll: number) => Point
    /* Every frame. `phase` is 0–1 over a loop. A launched eruption shows while its clock is between 0 and 1, and fades out early as its fade nears 1. */
    update: (phase: number, view: {
        squash: number
        // The star's 12 colors, 0–1
        colors: readonly Rgb[]
        // How squarely a point on the star faces the eye: 1 straight at it, 0 at the edge
        facing: (at: Point) => number
    }, clocks?: readonly number[], fades?: readonly number[]) => void
    /* Star radii above the edge, at each click's Flare Size */
    launchReach: (clocks: readonly number[]) => number
    /* The same for a camera's zoom, easing to 0 as each one ends */
    launchHold: (clocks: readonly number[], fades?: readonly number[]) => number
    pieces: () => number
}
export declare const createFire: (three: FireClasses, knobs: FireKnobs) => Fire
