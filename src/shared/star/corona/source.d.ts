import type { CoronaKnobs, CoronaStar, Source } from './types.js'

export declare const SECTORS: number
/* Radians a full sway bends a far streamer */
export declare const SWAY: number
export declare const createCoronaKnobs: () => CoronaKnobs
/* Height over width of the star's outline */
export declare const tallOf: (star: Pick<CoronaStar, 'tip' | 'squash'>) => number
/* Star radii under the edge where the back band starts, because a pixel grid rounds the disc differently */
export declare const underEdge: (star: Pick<CoronaStar, 'outline' | 'samples'>) => number
export declare const createSource: (star: CoronaStar, knobs: CoronaKnobs) => Source
