import type { DeadLooks } from '../deadStar/surface.js'
import type { BakeGround, BakeRim } from './bake.js'
import type { DeadPart } from './looks.js'

/* A Dead Star's whole ground on one flat picture */
export declare const bakeDead: BakeGround<DeadPart, DeadLooks>
/* Its glow, laid out flat. The half in front is empty. */
export declare const bakeGlow: BakeRim<DeadPart, DeadLooks>
