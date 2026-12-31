import type { Node } from 'three/webgpu'

/* Places in the star's list of 12 colors: white-hot, bright, surface, shade, deep, vein, spot core, corona inner, corona middle, corona outer, prominence, prominence deep */
type Steps = number[]
export declare const HOT: Steps
export declare const FLAME: Steps
export declare const DARK: Steps
export declare const DUST: Steps
export declare const SPILL: Steps

/* What a corona returns: a smooth value from just before the palette step */
export interface CoronaTone {
    /* 1 is the first of `steps`, 0 is past the last one, and nothing shows below that */
    heat: Node<'float'>
    steps: number[]
    /* PPP's: the share of a step that dithers */
    hatch: number
    /* 0–1, for a shape that has an edge apart from its heat */
    cover?: Node<'float'> | null
    /* A tone on top of this one, with a `cover` */
    over?: CoronaTone
}
export declare const tone: (heat: Node<'float'>, steps: number[], hatch?: number, cover?: Node<'float'> | null) => CoronaTone
export declare const spill: (heat: Node<'float'>) => CoronaTone
