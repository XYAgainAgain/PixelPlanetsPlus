import type { Texture, Vector3, WebGPURenderer } from 'three/webgpu'
import type { CoronaShape } from '../star/corona/types.js'
import type { Parts } from './looks.js'
import type { AnyStar, ThreeModule } from './star.js'

/* Radians between two texels of a corona's picture */
export declare const RIM_TEXEL: number
/* Star radii from the edge to the bottom of the picture behind a star */
export declare const UNDER: number
/* The heights that the picture in front of a star spans, in star radii from its edge */
export declare const frontSpan: (corona: Pick<CoronaShape, 'front'> | undefined, reach: number) => readonly [low: number, high: number]

/* The shaders that bake one star. Stars with the same parts share them. When one fails to build, `whole` is false, the ground is one plain color or the rim is null, and the next prepare() tries again. */
export interface Baked { readonly ground: object | null, readonly rim: Partial<Pick<CoronaShape, 'front'>> | null, readonly back: boolean, readonly whole: boolean }
export interface Baker {
    /* One layer per star, from starMap() or from a Dead Star's surface */
    grounds: Texture
    /* Two layers per star, behind and in front: once around the edge, and from the lowest height to the highest */
    rims: Texture
    prepare: (parts: Parts) => Promise<Baked>
    drawGround: (baked: Baked, entry: AnyStar, layer: number) => void
    /* Call it after any drawGround(), for the smaller copies */
    finishGrounds: () => void
    /* `at` is the camera in the star's frame, `turning` the star's rotations so far, and `across` its size on screen in pixels */
    drawRim: (baked: Baked, entry: AnyStar, layer: number, at: Vector3, turning: number, across: number) => void
    dispose: () => void
}
export declare const createBaker: (THREE: ThreeModule, renderer: WebGPURenderer, count: number) => Baker
