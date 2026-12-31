import type { BufferGeometry, Node } from 'three/webgpu'
import type { CoronaShape } from '../star/corona/types.js'
import type { ThreeModule } from './star.js'

/* Texels of a corona's picture: around the star, and from its lowest height to its highest */
export declare const AROUND: number
export declare const UP: number
/* Radians between two texels of a corona's picture */
export declare const RIM_TEXEL: number
/* Star radii from the edge to the bottom of the picture behind a star */
export declare const UNDER: number
/* The heights that the picture in front of a star spans, in star radii from its edge */
export declare const frontSpan: (corona: Pick<CoronaShape, 'front'> | undefined, reach: number) => readonly [low: number, high: number]

/* Where a full quad's pixel reads in a texture */
export declare const spot: Node<'vec2'>
/* Gives a corona band's geometry the `around` that flat() reads, 0–1 once around */
export declare const withAngles: (THREE: ThreeModule, geometry: BufferGeometry) => BufferGeometry
/* A vertexNode that lays the star's edge out flat: around it from left to right, and `low` to `high` down the screen, so that a texture read finds `low` at v = 0 */
export declare const flat: (level: Node<'float'>, span: readonly [low: Node<'float'>, high: Node<'float'>]) => Node<'vec4'>
/* From a screen color and its cover to light that can be blurred */
export declare const lit: (seen: Node<'vec4'>) => Node<'vec4'>
