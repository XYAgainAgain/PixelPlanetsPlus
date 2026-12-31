import type { Mesh } from 'three/webgpu'
import type { Host } from './compile.js'
import type { Parts } from './looks.js'
import type { ThreeModule } from './star.js'

/* Places in one near star's drawing order, from the ball to the corona in front */
export declare const PLACES: number
/* The cover of a ball at this share and light */
export declare const solidOf: (share: number, light: number) => number
/* 0–1, how much a star's front layers hide at this light */
export declare const hidingOf: (light: number) => number

/* A ball, a corona, a set of prominences, or a whole Dead Star */
export interface Piece {
    readonly key: string
    readonly meshes: readonly Mesh[]
    compiled: boolean
}
export interface Wardrobe {
    /* `part` is the one of this kind from partsOf(). The piece is the caller's until give(). */
    take: <Kind extends 'ball' | 'corona' | 'fire' | 'dead'>(kind: Kind, part: NonNullable<Parts[Kind]>) => Promise<Piece>
    give: (piece: Piece) => void
    /* Builds a piece's shaders while it is out of sight. When that fails, the piece is thrown away, so don't give it back. */
    compile: (piece: Piece, host: Host) => Promise<void>
    /* How many unworn pieces it holds */
    spares: () => number
    /* Pieces that stars still wear go when they come back, and a shader that is still being built keeps what it needs until it is done */
    dispose: () => void
}
/* Keeps up to `spares` unworn pieces per key, 3 by default */
export declare const createWardrobe: (THREE: ThreeModule, options?: { readonly spares?: number }) => Wardrobe
