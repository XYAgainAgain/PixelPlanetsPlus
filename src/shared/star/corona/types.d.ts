import type { Node, UniformNode, Vector2, Vector3, Vector4 } from 'three/webgpu'
import type { BandTide } from '../tide.js'
import type { CoronaTone } from './tones.js'

type Scalar = Node<'float'>
export interface Live { readonly value: number }

/* What a corona reads of its star, set by the host before each draw. The card is the plane across the line of sight, x right and y down. */
export interface CoronaStar {
    /* From spreadSeed() in ../../rng.js */
    seed: UniformNode<'uint', number>
    /* Churn cycles, as in StarLook */
    time: Live
    /* The star's diameter on screen in pixels, 16 or more */
    samples: Live
    /* As in starBulge() */
    outline: UniformNode<'float', number>
    /* Pole-to-pole over equator width; 1 on a card whose host undoes the squash, as card.js does */
    squash: Live
    /* The squash that such a host undoes; it needs `near` too */
    oblate?: Node<'float'>
    /* Radians. The eye looks from (−cos tip · sin turn, −sin tip, cos tip · cos turn) in the star's frame. */
    tip: Live
    turn: Live
    /* `turn` without the star's rotation, because fine noise flickers at a rotating star's edge */
    grip: Live
    /* Radians the pole leans on screen; only the knobs' `sway` reads it */
    tilt?: Live
    /* 1 ÷ the eye's distance in star radii, under 1. Without it, the eye is infinitely far. */
    near?: Live
    /* The teardrop of a star with a close partner, from bandTide(). A star without one pays nothing for it. */
    tide?: BandTide | null
}

export interface CoronaKnobs {
    /* Star radii above the edge, over 0. PPP uses 0.05–1.5. */
    reach: UniformNode<'float', number>
    /* 0–1 */
    strength: UniformNode<'float', number>
    /* 0–1, where the star is in its pulse; 0.5 is rest */
    pulse: UniformNode<'float', number>
    /* Star radii on screen, y down, that a drag trails the far gas by; its length is 0–1.1 */
    sway: UniformNode<'vec2', Vector2>
}

/* A point of the card, with the sway and the edge's bulge undone */
export interface CoronaPlace {
    /* Star radii above the edge */
    readonly h: Scalar
    /* 0 at the edge, 1 at the full reach */
    readonly t: Scalar
    /* On a perfectly round star of radius 1, level with the pole */
    readonly at: Node<'vec2'>
    /* Unit: the star's edge below this point, in the star's frame */
    readonly rim: Node<'vec3'>
    /* `rim` turned by `grip` */
    readonly still: Node<'vec3'>
    /* Level → the frame of `still` */
    readonly steady: (level: Node<'vec2'>) => Node<'vec3'>
    /* The painter's `lap` here, or 0 */
    readonly lap: Scalar
    /* `still` with the edge's slow drift, for pointBand(); only on a star with a `tide` */
    readonly drifted?: Node<'vec3'>
}
export interface Painter<Out = CoronaTone, Place = CoronaPlace> {
    paint: (place: Place) => Out
    /* Per vertex, so a slow noise of the angle alone is almost free */
    lap?: (rim: Node<'vec3'>) => Scalar
    /* Cheaply rejects pixels before the rest of the place */
    only?: (at: Node<'vec2'>) => Node<'bool'>
    rooms?: ReturnType<Source['rooms']>
}
/* `front` is the half over the disc. `soft` rounds off hard shapes, for a star without a pixel grid. */
export type CoronaStyle = (source: Source, front: boolean, soft?: boolean) => Painter
export interface CoronaShape {
    style: CoronaStyle
    /* Star radii above the edge where the half over the disc starts and ends; null is the full reach */
    front: readonly [from: number, to: number | null]
}

export interface Root { readonly x: number, readonly y: number, readonly z: number, readonly any: number }
/* What a shape can touch, level with the pole: angle and half-angle in radians, radii in star radii */
export interface Room { readonly angle: number, readonly span: number, readonly low: number, readonly high: number }
type AddRoom = (room: Room) => void

/* A corona's numbers for one star, worked out on the CPU at each refresh() */
export interface Source {
    star: CoronaStar
    knobs: CoronaKnobs
    live: (get: () => number) => UniformNode<'float', number>
    livePair: (set: (value: Vector2) => void) => UniformNode<'vec2', Vector2>
    liveTriple: (set: (value: Vector3) => void) => UniformNode<'vec3', Vector3>
    /* x is the cosine, y the sine */
    spin: (angle: Live) => UniformNode<'vec2', Vector2>
    /* 0–1, `laps` rounds per churn; `start` is 0–1 */
    clock: (laps: number, start?: number) => number
    wave: (laps: number, start?: number) => UniformNode<'float', number>
    /* As drift() in ../parts.js */
    orbit: (laps: number, reach: number, start?: number) => UniformNode<'vec3', Vector3>
    quads: (count: number, set: (value: Vector4, index: number, roots: readonly Root[]) => void) => UniformNode<'vec4', Vector4>[]
    /* One vec4 per sector of the card */
    rooms: (fill: (add: AddRoom) => void) => { element: (sector: Node<'int'>) => Node<'vec4'> }
    /* `width` vec4s per shape, filed by sector so a pixel visits only the few nearby. There are 32 sectors and 256 places,
       a shape takes one in every sector that it touches, and refresh() throws when they run out. */
    list: (width: number, fill: (add: (room: Room, ...values: number[]) => void, roots: readonly Root[]) => void) => {
        rooms: ReturnType<Source['rooms']>
        near: (at: Node<'vec2'>) => { first: Node<'int'>, count: Node<'int'> }
        read: (item: Node<'int'>, part?: number) => Node<'vec4'>
    }
    /* A pole's share of the way from the disc's center to its edge: 1 for the pole on the eye's side, −1 for the other */
    pole: (side?: number) => number
    /* Level with the pole. `short` is 1 at the edge, near 0 in the middle; z is above 0 on the near side. */
    gaze: (root: Pick<Root, 'x' | 'y' | 'z'>) => { x: number, y: number, z: number, short: number }
    refresh: () => void
}
