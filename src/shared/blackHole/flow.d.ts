import type { Node } from 'three/webgpu'
import type { HoleUniforms } from './blackHole.js'

export interface Place {
    /* ln(radius ÷ inner) */
    readonly folds: Node<'float'>
    /* `folds` as a share, 1 at the outer edge */
    readonly share: Node<'float'>
    /* Turns around the disk, and the turns that one cycle adds here */
    readonly turn: Node<'float'>
    readonly rate: Node<'float'>
    /* Turns that a cycle winds over an e-fold */
    readonly wind: Node<'float'>
    /* E-folds that an art pixel spans */
    readonly texel: Node<'float'>
    /* 0 where the near half is edge-on, 1 elsewhere */
    readonly open: Node<'float'>
    /* 1 on the first image, 0 on the later ones */
    readonly direct: Node<'float'>
}
export interface Flow {
    /* Call it once in the host's Fn, before the rest */
    readonly start: () => void
    /* Two noises, about −1 to 1. count: whole cells around the disk. rows: cells per e-fold of radius. push: in e-folds. */
    readonly streaks: (place: Place, count: number, rows: number, salt: number, push?: Node<'float'>) => Node<'vec2'>
    /* `streaks` times `visible`, at no cost where that is 0 */
    readonly fine: (place: Place, count: number, rows: number, salt: number, push?: Node<'float'>) => Node<'vec2'>
    /* 0 where a pattern this fine falls between the art pixels */
    readonly visible: (place: Place, count: number, rows: number) => Node<'float'>
    /* The same place with its arms leaning back by `twist` turns per e-fold */
    readonly wound: (place: Place, twist: Node<'float'>) => Place
}
export declare const createFlow: (u: HoleUniforms) => Flow
