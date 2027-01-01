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
/* partsOf() for stars that share a wardrobe. A star with one look gets a ball for two looks where another of `entries` needs that ball anyway.
   It never gets one whose key is in `failed`, which may grow. */
export declare const sharedPartsOf: (entries: readonly AnyStar[], failed?: ReadonlySet<string>) => (entry: AnyStar) => Parts
/* Whether a corona skips its saved picture, so that its live shader builds during load() */
export declare const startsLive: (corona: CoronaPart | null | undefined) => boolean
/* Whether a live far corona would show nothing that the saved one doesn't */
export declare const staysSaved: (parts: Parts) => boolean

/* Each loads only the files it needs */
export declare const loadBall: (part: BallPart) => Promise<[AnyLook, AnyLook | null]>
export declare const loadCorona: (part: CoronaPart) => Promise<CoronaShape>
export declare const loadDead: (part: DeadPart) => Promise<DeadLooks>
