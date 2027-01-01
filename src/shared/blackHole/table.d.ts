/* Lengths are horizon radii */
export declare const SHADOW: number
export declare const COLUMNS: number
export declare const ROWS: number
export declare const CROWD: number
export declare const SPREAD: number
/* Radians */
export declare const MOST_BEND: number
/* `count` values of v = b ÷ distance along one path, `angle` radians apart. A path that has left stays below 0, and a swallowed one at 1.25 b.
   One that still circles after them goes on up to `most` rows, to find its bend. */
export declare const tracePath: (b: number, angle: number, count: number, most?: number) => { v: Float64Array, bend: number }
/* COLUMNS × ROWS half-float RGBA, for a linear filter. readLens() reads it. */
export declare const lensTable: () => Uint16Array
