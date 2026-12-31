import type { Node, UniformArrayNode, Vector4 } from 'three/webgpu'
import type { Direction } from './numbers.js'
import type { QuakeUniforms } from './quakes.js'

export interface Ink {
    /* 0 (darkest) to 1 (white-hot), about 0.5 on average */
    readonly heat: Node<'float'>
    /* 0 is none, 0.5 the glowing crack color, 1 white-hot */
    readonly line?: Node<'float'>
    /* 0–1; 1 is a third of the ramp darker */
    readonly dark?: Node<'float'>
}
export interface CrystalInk extends Ink {
    /* 1 where crystal has grown; all 0 at `grown` 0, all 1 at 1 */
    readonly solid: Node<'float'>
}

export interface DeadKnobs {
    /* Ripples, facets, or cracks per star radius, above 0. PPP uses 3 on a white dwarf, 1.7 on a neutron star, and 1.9 on a magnetar, over Scale 0.33–3. */
    cells: Node<'float'>
    /* Whole, 1–7, from octavesFor() in ../star/numbers.js */
    octaves: Node<'int'>
}
export interface CrystalKnobs extends DeadKnobs {
    /* 0–1, how much of the star has frozen */
    grown: Node<'float'>
}
export interface NeutronKnobs extends DeadKnobs {
    /* 0–1, the size of the hot spots */
    hot: Node<'float'>
}
export interface CrustKnobs extends NeutronKnobs {
    /* 0–1, how far the cracks open */
    open: Node<'float'>
}

/* Rows that are the same for every pixel. The look's `fill` sets them on the CPU before each draw, and the host sends them as one uniform array. */
export type Rows = readonly Vector4[]
export type RowsNode = UniformArrayNode<'vec4'>
/* One star at one moment, in plain numbers. The first six are what the look's nodes hold. */
export interface Moment {
    /* Spread */
    readonly seed: number
    readonly cells: number
    readonly octaves: number
    readonly open: number
    readonly samples: number
    readonly time: number
    readonly viewer: Direction
    /* 0–1 over the loop */
    readonly phase: number
    /* Whole churn cycles in the loop */
    readonly churns: number
    /* How long the loop really takes, so that short ones never strobe */
    readonly seconds: number
}
/* A look that reads rows. Give `fill` the same array each time, because Kintsugi and Plates keep a tree for it. */
export type Filled<Look> = Look & { readonly rows: number, readonly fill: (rows: Rows, star: Moment) => void }
type Reads = { readonly rows?: number, readonly fill?: (rows: Rows, star: Moment) => void }

/* Call it inside the host's Fn. The pass in heat.js comes next. */
type DeadLook<Knobs extends DeadKnobs, More extends unknown[] = [], Out extends Ink = Ink> = Reads & ((
    /* Unit, in the star's frame, with y through the poles. +y is down in PPP's picture, so a y-up sphere negates y to match it. */
    direction: Node<'vec3'>,
    /* From spreadSeed() in ../rng.js */
    seed: Node<'uint'>,
    knobs: Knobs,
    /* The star's diameter on screen in pixels, one number for the whole star, as in StarLook. 6 or more. */
    samples: Node<'float'>,
    /* Churn cycles; each whole one closes the loop. Wrap a long clock to 0–1. */
    time: Node<'float'>,
    ...more: [...More, rows?: RowsNode | null, /* For a star without a pixel grid */ soft?: boolean]
) => Out)

export type Ripples = DeadLook<DeadKnobs>
/* `viewer`: unit, from the star's center to the camera, turned into the star's frame like `direction` (a y-up sphere negates its y too).
   One direction for the whole star, never one per pixel, and the same one that `fill` gets. */
export type Crystal = DeadLook<CrystalKnobs, [viewer: Node<'vec3'>], CrystalInk>
export type Neutron = DeadLook<NeutronKnobs>
/* Draws the quakes too */
export type Crust = DeadLook<CrustKnobs, [quakes: QuakeUniforms]>

/* A point around the star's outline, on a card that faces the camera */
export interface GlowPlace {
    /* 0 at the star's edge, 1 at the full reach */
    readonly t: Node<'float'>
    /* Unit: the star's edge below this point, in the star's frame. Halo reads it. */
    readonly rim: Node<'vec3'>
    /* From the star's center, on the card, x right and y down, turned so that y runs along the leaning pole. Only its angle counts. Sparkle reads it. */
    readonly at: Node<'vec2'>
}
/* 1 is white-hot, and 0 or less draws nothing. PPP multiplies it by 0.6 on a white dwarf. */
export type Glow<Needs extends keyof GlowPlace = keyof GlowPlace> = Reads & ((
    place: Pick<GlowPlace, Needs>,
    seed: Node<'uint'>,
    /* 0–1 */
    strength: Node<'float'>,
    samples: Node<'float'>,
    time: Node<'float'>,
    rows?: RowsNode | null,
    soft?: boolean,
) => Node<'float'>)
