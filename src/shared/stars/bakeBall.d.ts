import type { AnyLook } from '../star/surface.js'
import type { BakeGround } from './bake.js'
import type { BallPart } from './looks.js'

/* A star's whole ground on one flat picture */
export declare const bakeBall: BakeGround<BallPart, [AnyLook, AnyLook | null]>
