import type { AnyStar } from './star.js'

/* Pixels of one star's cell in the picture, and how many cells lie side by side. `heat` is the height of the heat map on top. */
export declare const CELL: { readonly width: number, readonly heat: number, readonly corona: { readonly width: number, readonly height: number }, readonly height: number, readonly across: number }
/* The heat at 0 in the picture, and the heat from there to 1 */
export declare const HEAT_LOW: number
export declare const HEAT_SPAN: number
export declare const VERSION: number

/* Far pictures of many stars in one lossless image. PPP's star-map tool makes it, and has to make it again after a change to the shaders. */
export interface Saved {
    readonly image: ImageBitmap
    /* By savedKey(): the star's cell, and its corona's `front` */
    readonly stars: Readonly<Record<string, readonly [cell: number, front: readonly [from: number, to: number | null] | null]>>
}
/* Entries with one key can share a saved picture. A change to what the picture shows gives a star another key, so its old picture is never used. */
export declare const savedKey: (entry: AnyStar) => string
/* The URLs of star-maps.webp and star-maps.json. It needs no three.js, and it rejects when a file fails to load, or when the index is for another version or picture size. A field closes the image after its last use, so load it again for another field. */
export declare const loadSaved: (picture: string, index: string) => Promise<Saved>
