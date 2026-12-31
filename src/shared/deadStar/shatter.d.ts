import type { Node } from 'three/webgpu'
import type { Direction } from './numbers.js'
import type { Moment, Rows, RowsNode } from './types.js'

export interface Tree {
    /* Levels per cell, per octave, and a base */
    readonly depth: readonly [number, number, number]
    /* The narrowest shard, in samples */
    readonly minPixels: number
    /* Two numbers to keep per shard. `middle` is its direction, and `facet` is random, 0–1. */
    readonly leaf: (middle: Direction, facet: Direction) => readonly [number, number]
}
export declare const SHATTER_ROWS: number
/* Grows a new tree only for a new seed, cells, octaves, or `samples` */
export declare const fillShatter: (rows: Rows, star: Pick<Moment, 'seed' | 'cells' | 'octaves' | 'samples'>, tree: Tree) => void

/* Called at each cut between the whole star and one shard: the distance past the cut and the piece's width in star radii, the cut's axis,
   a random 0–1, and the level from 0. Returns the distance, bent if the cut should bend. */
type Seam = (offset: Node<'float'>, span: Node<'float'>, axis: Node<'vec3'>, phase: Node<'float'>, level: Node<'float'>) => Node<'float'>
/* The leaf of the shard at `at` */
export declare const readShatter: (at: Node<'vec3'>, rows: RowsNode, seam: Seam) => Node<'vec2'>
