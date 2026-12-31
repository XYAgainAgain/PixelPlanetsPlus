import type { PerspectiveCamera } from 'three/webgpu'

/* Pixels across a star's ball: where a near star gets built, where it takes over from the far picture, and where it hands back */
export declare const BUILD: number
export declare const NEARER: number
export declare const FARTHER: number

/* 0–1, the light of the prominences */
export declare const fireShare: (across: number) => number
/* For starSurface()'s `most`, with `crowd` big near stars in view */
export declare const surfaceSamples: (across: number, crowd?: number) => number
/* Whether a near star of this size counts for `crowd` */
export declare const isBig: (across: number) => boolean
type Eye = { readonly x: number, readonly y: number, readonly z: number }
/* `eye` is the camera from the center of a ball of radius 1, and `height` the picture's in device pixels */
export declare const acrossOf: (eye: Eye, camera: PerspectiveCamera, height: number) => number
/* As acrossOf(). `samples` is for writeStar() and writeCorona(). */
export declare const sizeOf: (eye: Eye, camera: PerspectiveCamera, height: number) => { across: number, samples: number }
