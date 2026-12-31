import type { Group, Matrix4, Vector3, WebGPURenderer } from 'three/webgpu'
import type { Host } from './compile.js'
import type { AnyStar, ThreeModule } from './star.js'

export interface FarStars {
    group: Group
    /* Builds the cards' shader */
    prepare: (host: Host) => Promise<unknown>
    /* Bakes the stars one after another, and waits for `shown` with each one's place in the list. It ends early once `stopped` says so.
       Gives back the places of stars whose shaders failed; calling it again retries those. */
    load: (shown: (index: number) => unknown, stopped: () => boolean) => Promise<number[]>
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
    /* Redraws the most outdated corona picture. Once a frame is enough. */
    refresh: () => void
    /* `ranked` holds the places in the list from the farthest star to the nearest. Where `splits` says so, a near star draws between two runs of cards.
       `orderAfter` gives the renderOrder of the cards that follow that rank, or follow none at −1. */
    draw: (ranked: readonly number[], splits: (index: number) => boolean, orderAfter: (rank: number) => number) => void
    dispose: () => void
}
/* All stars as cards, each with its ball and its corona at the star's first moment. Good up to about 80 pixels across. Skips pulsars.
   They take one draw call, and up to six when near stars stand between them. */
export declare const createFarStars: (THREE: ThreeModule, renderer: WebGPURenderer, entries: readonly AnyStar[]) => FarStars
