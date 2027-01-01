import type { Node, TextureNode } from 'three/webgpu'

/* The table's column for paths aimed `b` from the middle. It costs more than a read, so work it out once per distance. */
export declare const lensColumn: (b: Node<'float'>) => Node<'float'>
/* angle: 0–π. xyz: v at that angle, a half turn on, and two. w: the whole bend. v ≤ 0 is a path that has left. */
export declare const readLens: (table: TextureNode, column: Node<'float'>, angle: Node<'float'>) => Node<'vec4'>
