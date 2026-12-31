import type { Node } from 'three/webgpu'
import type { SpotReading } from './spots.js'

export interface HeatKnobs {
    /* 0–1.4 */
    contrast: Node<'float'>
    /* From starNumbers(), about −0.65 to 0.7 */
    warmth: Node<'float'>
    /* 0 up; brightens the poles and darkens the equator */
    poles: Node<'float'>
    /* 0–1, how much the edge darkens */
    limb: Node<'float'>
    /* 0–1, the least heat that the edge shade leaves; colder ground keeps its heat */
    limbFloor: Node<'float'>
}

/* A look with everything but the direction filled in; returns raw heat */
export type ReadLook = (at: Node<'vec3'>) => Node<'float'>

type Second =
    /* `blend` is the second look's share, 0–1 */
    | { second: ReadLook, blend: Node<'float'> }
    | { second?: null, blend?: Node<'float'> | null }
/* Finished heat, about 0–1 and not clamped: the last step before a palette. Call it inside the host's Fn. */
export declare const starHeat: (star: Second & {
    /* As in StarLook */
    direction: Node<'vec3'>
    /* 0 (the edge) to 1 (straight at the viewer), never negative; see starFacing() in shape.js */
    facing: Node<'float'>
    knobs: HeatKnobs
    first: ReadLook
    /* From readSpots(), for a star that wears spots */
    spot?: SpotReading | null
}) => Node<'float'>

/* The last part of starHeat(): the darker edge */
export declare const edgeShade: (heat: Node<'float'>, facing: Node<'float'>, knobs: Pick<HeatKnobs, 'limb' | 'limbFloor'>) => Node<'float'>
