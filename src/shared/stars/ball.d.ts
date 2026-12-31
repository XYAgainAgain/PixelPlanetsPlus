import type { AnyLook } from '../star/surface.js'
import type { BallPart } from './looks.js'
import type { Make } from './wardrobe.js'

/* A star's ball */
export declare const make: Make<BallPart, [AnyLook, AnyLook | null]>
