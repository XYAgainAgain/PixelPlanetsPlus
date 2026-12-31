import type { Burst } from './bursts.js'
import type { V3 } from './motion.js'
import type { BeamId, PulsarKnobs, StyleId } from './spec.js'
import type { uniformsOf } from './uniforms.js'
import type { Wave } from './wobble.js'

/* A pulsar in star-looks.json, with `type` "pulsar". Its knobs are PPP's. In 3D the beams are always an hourglass. */
export interface PulsarEntry {
    readonly look: { readonly style: StyleId, readonly beams: BeamId }
    /* The knobs in spec.js, with these two in radians */
    readonly settings: Omit<PulsarKnobs, 'style' | 'beams' | 'lean' | 'beamWidth'> & {
        readonly seed: number
        /* Spin axis to beam */
        readonly lean: number
        /* Across the whole cone */
        readonly beamWidth: number
    }
    /* #rrggbb, one per SLOTS name in spec.js */
    readonly colors: readonly string[]
    /* Radians: PPP's lean to the right, nod toward the viewer, and starting turn */
    readonly pose: { readonly tilt: number, readonly tip: number, readonly pivot: number }
    readonly corona?: null
    /* The sizes of its saved 2D loops, in art pixels across */
    readonly loop?: { readonly discs: readonly number[] }
}
export declare const specOf: (entry: PulsarEntry) => PulsarKnobs
/* Radians, for a y-up group that PPP's camera would see from +z: `rotation.set(...groupAngles(entry), 'ZXY')` */
export declare const groupAngles: (entry: Pick<PulsarEntry, 'pose'>) => [x: number, y: number, z: number]

export interface FlowOptions {
    /* For a viewer who asked for reduced motion */
    readonly calm?: boolean
    /* Seconds that the frame spans, up to now; by default a 60th. pulsarMoment goes by the entry's `shutter` too, as openFor does. */
    readonly open?: number
    /* Seconds after which everything repeats */
    readonly loop?: number
    /* The clock runs backward, so every blur and wake lies on the other side */
    readonly back?: boolean
    /* 0–1, for a hand that slows the star: at 0, nothing trails, and the two sides of `back` look the same. Scale `open` with it. */
    readonly wake?: number
}
export interface Flowing {
    // The upper beam's heading now, x and z, a unit vector. Also the ball's z axis.
    sweep: [number, number]
    // 1, or −1 for a backward spin
    way: number
    // The way that things visibly turn: `way`, or its opposite on a backward clock. Blurs and wakes lie behind it.
    trail: number
    wake: number
    // Radians that the star turns while the frame is open, up to a whole turn, and in a second
    blur: number
    rate: number
    // Noise cells along the beams, and how many before they repeat
    flow: number
    period: number
    // Radians that the field's lines have drifted around the spin axis
    drift: number
    // The phase and seed for buildArcs, whose lightning strikes anew each lap
    bolts: { readonly phase: number, readonly seed: number }
    // Empty when calm
    bursts: Burst[]
    wave: Wave
    // Radians to lean everything by
    sway: number
}
/* What moves on the hourglass's clock, in the star's upright frame. `turn` is the beams' turn now, and `rate` is their turns a second. */
export declare const flowAt: (spec: PulsarKnobs & { readonly seed: number }, seconds: number, turn: number, rate: number, options?: FlowOptions) => Flowing

/* Everything that moves, at one moment of any clock. `eye` is as in motion.js. */
export declare const pulsarMoment: (entry: PulsarEntry, seconds: number, eye: V3, options?: Pick<FlowOptions, 'calm' | 'open' | 'back'>) =>
    Omit<ReturnType<typeof uniformsOf>, 'flow'> & Flowing & { spec: PulsarKnobs & { readonly seed: number } }
