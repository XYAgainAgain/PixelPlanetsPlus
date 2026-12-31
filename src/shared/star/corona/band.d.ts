import type { BufferAttribute, BufferGeometry, Node, UniformNode, Vector2 } from 'three/webgpu'
import type { CoronaTone } from './tones.js'
import type { CoronaKnobs, CoronaPlace, CoronaShape, CoronaStar, CoronaStyle, Painter } from './types.js'

/* The mesh of any band, with the classes from the host's three.js. z is 0 on the inner circle, 1 on the star's edge, and 2 on the outer one.
   Segments share no vertices, so neighbors can cover different heights. The `sector` attribute is a segment's place in Source.rooms(). */
export declare const createBandGeometry: (three: { BufferAttribute: typeof BufferAttribute, BufferGeometry: typeof BufferGeometry }) => BufferGeometry

export interface BandPoint {
    /* Star radii from the star's center, on the card, turned so that y runs along the leaning pole */
    level: Node<'vec2'>
    /* The edge's bulge, 1 on a round star */
    edge: Node<'float'>
    lap: Node<'float'>
    /* From Band.thin(). visit() needs it on a star with a `tide`. */
    thin?: Node<'vec2'>
}
/* `Place` is what the painter takes: a CoronaPlace, or more that the host adds */
export interface Band<Out = CoronaTone, Place = CoronaPlace> {
    /* Call it before each draw, because it sets the uniforms */
    refresh: () => void
    /* x: cosine, y: sine; null without the star's `tilt` */
    tilt: UniformNode<'vec2', Vector2> | null
    /* A corner of the mesh, inside the host's vertex Fn. Pass its values on to the fragment stage as varyings. */
    corner: () => BandPoint
    /* The same for BandPoint.thin, only on a star with a `tide` */
    thin: () => Node<'vec2'>
    /* Inside the host's fragment Fn: calls `draw` in a branch, where the band is. `fade` is 0–1, or null for none. */
    visit: (point: BandPoint, draw: (place: CoronaPlace, paint: (place: Place) => Out, fade: Node<'float'> | null) => void) => void
}
export declare const createBand: <Out, Place>(star: CoronaStar, knobs: CoronaKnobs, style: (...args: Parameters<CoronaStyle>) => Painter<Out, Place>, options: {
    /* The half over the disc */
    front: boolean
    /* Star radii above the edge; a null `from` is just under the edge, and a null `to` is the full reach */
    from?: number | null
    to?: number | null
    soft?: boolean
}) => Band<Out, Place>
export declare const createCorona: (star: CoronaStar, knobs: CoronaKnobs, corona: CoronaShape, soft?: boolean) => { behind: Band, front: Band }
