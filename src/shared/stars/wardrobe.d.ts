import type { Mesh, Vector3 } from 'three/webgpu'
import type { Host } from './compile.js'
import type { Parts } from './looks.js'
import type { AnyStar, ThreeModule } from './star.js'

/* Places in one near star's drawing order, from the ball to the corona in front */
export declare const PLACES: number

/* A ball, a corona, a set of prominences, or a whole Dead Star */
export interface Piece {
    readonly key: string
    readonly meshes: readonly Mesh[]
    compiled: boolean
    /* Sets every uniform for one frame. A ball gives back its size from the pulse. */
    readonly write: (entry: AnyStar, moment: Moment) => number | void
}
/* One frame of one star */
export interface Moment {
    /* The camera in the star's frame, with y down */
    readonly eye: Vector3
    /* Pixels across the ball, and the detail for writeStar() */
    readonly across: number
    readonly samples: number
    readonly crowd: number
    /* The star's loops since it showed, and since the clock's 0 */
    readonly phase: number
    readonly turning: number
    /* Both 0–1, as in Star.fade() */
    readonly share: number
    readonly light: number
    /* Pixels per star radius at distance 1 */
    readonly focal: number
}
/* What each kind's file exports. `shape` makes what all pieces share, once per name, and `drop` lets go of what is a piece's alone. */
export type Make<Part, Looks> = (THREE: ThreeModule, part: Part, looks: Looks, shape: <Shape extends { dispose: () => void }>(name: string, make: () => Shape) => Shape) => Pick<Piece, 'meshes' | 'write'> & { readonly drop?: () => void }
type Kind = 'ball' | 'corona' | 'fire' | 'dead'
export interface Wardrobe {
    /* After a part fails, a star that only borrowed it gets another one here */
    partsOf: (entry: AnyStar) => Parts
    /* `part` is the one of this kind from this wardrobe's partsOf(). The piece is the caller's until give(). */
    take: <K extends Kind>(kind: K, part: NonNullable<Parts[K]>) => Promise<Piece>
    give: (piece: Piece) => void
    /* Has a spare one built by `build`, for the next take(), which waits for it. It rejects when `build` does.
       A call for a key that is already on its way gets the same promise, and its `build` isn't called. */
    stock: <K extends Kind>(kind: K, part: NonNullable<Parts[K]>, build: (piece: Piece) => Promise<unknown> | null) => Promise<void>
    /* Builds a piece's shaders while it is out of sight. When that fails, the piece is thrown away, so don't give it back. */
    compile: (piece: Piece, host: Host) => Promise<void>
    /* How many unworn pieces it holds */
    spares: () => number
    /* Pieces that stars still wear go when they come back, and a shader that is still being built keeps what it needs until it is done */
    dispose: () => void
}
/* Keeps up to `spares` unworn pieces per key, 3 by default. `entries` are the stars that will share it; see sharedPartsOf(). */
export declare const createWardrobe: (THREE: ThreeModule, options?: { readonly spares?: number, readonly entries?: readonly AnyStar[] }) => Wardrobe
