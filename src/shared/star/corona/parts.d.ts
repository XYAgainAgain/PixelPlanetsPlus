import type { Node } from 'three/webgpu'
import type { CoronaPlace, Source } from './types.js'

/* Bends a noise's input, because value noise shows its straight grid on a sharp picture */
export declare const unbox: (at: Node<'vec3'>) => Node<'vec3'>
/* A noise's input that flows outward `laps` times per churn, with `freq` cells around the edge. Its shapes are round on screen at `stretch` 1. */
export declare const createStream: (source: Source, freq: number, tube: number, stretch: number, laps: number) => (place: Pick<CoronaPlace, 'h' | 'still'>) => Node<'vec3'>
