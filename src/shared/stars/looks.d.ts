import type { AnyLook } from '../star/surface.js'
import type { CoronaShape } from '../star/corona/types.js'
import type { DeadLooks } from '../deadStar/surface.js'
import type { AnyStar } from './star.js'

export interface BallPart { readonly first: string, readonly second: string | null, readonly key: string }
export interface CoronaPart {
    readonly style: string
    /* Whether the half behind the star draws */
    readonly back: boolean
    readonly key: string
}
export interface DeadPart { readonly parts: Readonly<Record<string, string>>, readonly ball: boolean, readonly key: string }
/* What a star wears, by name. Stars with the same key can wear the same shader. */
export interface Parts {
    readonly ball?: BallPart | null
    readonly corona?: CoronaPart | null
    readonly fire?: { readonly key: string } | null
    readonly dead?: DeadPart | null
    readonly pulsar?: { readonly key: string } | null
}
export declare const partsOf: (entry: AnyStar) => Parts

/* Each loads only the files it needs */
export declare const loadBall: (part: BallPart) => Promise<[AnyLook, AnyLook | null]>
export declare const loadCorona: (part: CoronaPart) => Promise<CoronaShape>
export declare const loadDead: (part: DeadPart) => Promise<DeadLooks>
