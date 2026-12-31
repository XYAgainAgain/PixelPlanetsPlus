import type { Node } from 'three/webgpu'

/* `cell` holds whole numbers. xyz: 0–1. w: −1 or 1. */
export declare const hashCell: (cell: Node<'vec3'>, salt: Node<'uint'>) => Node<'vec4'>
/* 0–1, at any point in space, one cell per unit, with no seam or poles when read on a sphere */
export declare const solidNoise: (at: Node<'vec3'>, salt: Node<'uint'>) => Node<'float'>
