import type { BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Node } from 'three/webgpu'

/* From the host's three.js */
export interface PieceClasses {
    BufferAttribute: typeof BufferAttribute
    InstancedBufferGeometry: typeof InstancedBufferGeometry
    InstancedInterleavedBuffer: typeof InstancedInterleavedBuffer
    InterleavedBufferAttribute: typeof InterleavedBufferAttribute
}
/* Floats per piece */
export declare const STRIDE: number
/* The place of a piece's kind among its floats: CARD, BURST, or 0 or 1 for a rope */
export declare const KIND: number
export declare const CARD: number
export declare const BURST: number
/* A quad's corners from (0, 0) to (1, 1), and its triangles */
export declare const SQUARE: readonly [corners: readonly (readonly number[])[], index: number[]]
/* A piece's floats, by fours */
export declare const readPiece: () => Node<'vec4'>[]
export declare const createPieces: (three: PieceClasses, most: number, corners: readonly (readonly number[])[], index: number[]) => {
    geometry: InstancedBufferGeometry
    /* STRIDE per piece, to write to before send() */
    floats: Float32Array
    /* Draws `count` pieces, and uploads those from `first` on */
    send: (count: number, first?: number) => void
}
