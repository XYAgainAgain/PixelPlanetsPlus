import type { DataTexture, Group, Matrix4, Vector3, WebGPURenderer } from 'three/webgpu'
import type { Host } from './compile.js'
import type { Saved } from './saved.js'
import type { AnyStar, ThreeModule } from './star.js'

export interface FarStars {
    group: Group
    /* A row of 7 colors per star */
    palette: DataTexture
    /* Builds the cards' shader */
    prepare: (host: Host) => Promise<unknown>
    /* Takes the saved pictures, and bakes the other stars all at once. It calls `shown` with each place of `order`, in that order, as they get ready, but not before `ready` resolves.
       It ends early once `stopped` says so. Gives back the places of stars whose shaders failed; calling it again retries those. */
    load: (order: readonly number[], ready: Promise<unknown>, shown: (index: number) => void, stopped: () => boolean) => Promise<number[]>
    /* The stars whose corona is a saved picture, which holds still. One that failed counts again after another load(). */
    still: (
        /* Also those whose live corona would look the same. Only the memory of the saved picture is a reason to build that. */
        all?: boolean,
    ) => number[]
    /* Loads the files that enliven() needs, and never rejects */
    fetch: (index: number) => Promise<unknown>
    /* Builds that star's live corona, which fades in over half a second of refresh() on a star from 12 pixels across. It gives back false when that fails, and then the saved one stays.
       Once `stopped` says so, it changes nothing and gives back true. */
    enliven: (index: number, stopped: () => boolean) => Promise<boolean>
    place: (
        index: number,
        /* From the star's frame to the world, with its rotation */
        matrix: Matrix4,
        /* The camera in the star's frame, with y down */
        eye: Vector3,
        /* Pixels across the ball */
        across: number,
        options?: {
            /* 0–1. It has to be 0 while the camera is so close that a card in front of the ball would be behind it. */
            readonly light?: number
            /* The `swell` that the near star's update() gives, 1 at rest */
            readonly swell?: number
            /* The star's rotations so far */
            readonly turning?: number
        },
    ) => void
    /* Draws the missing corona pictures, and redraws the most outdated one if it is more than half a pixel off. A saved one is only outdated by a new size.
       It skips a star that place() gave no light or less than 2 pixels across. Once a frame is enough. */
    refresh: (
        /* Seconds since the last call, for the fade from a saved corona to a live one. Without it, a live one shows at once. */
        gap?: number,
    ) => void
    /* `ranked` holds the places in the list from the farthest star to the nearest. Where `splits` says so, a near star draws between two runs of cards.
       `orderAfter` gives the renderOrder of the cards that follow that rank, or follow none at −1. */
    draw: (ranked: readonly number[], splits: (index: number) => boolean, orderAfter: (rank: number) => number) => void
    dispose: () => void
}
/* All stars as cards, each with its ball and its corona at the star's first moment. Good up to about 80 pixels across. Skips pulsars.
   They take one draw call, and up to six when near stars stand between them. */
export declare const createFarStars: (THREE: ThreeModule, renderer: WebGPURenderer, entries: readonly AnyStar[], saved?: Saved | Promise<Saved | null> | null) => FarStars
