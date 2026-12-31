import type * as Three from 'three/webgpu'
import type { DeadEntry } from '../deadStar/surface.js'
import type { PulsarEntry } from '../pulsar/entry.js'
import type { CoronaEntry } from '../star/corona/entry.js'
import type { Host } from './compile.js'
import type { Wardrobe } from './wardrobe.js'

export type ThreeModule = typeof Three
export interface Point { readonly x: number, readonly y: number, readonly z: number }
interface Shared {
    /* Layers to leave out: Surface, Corona, CoronaBack, Prominences, or a pulsar's only one, Pulsar */
    readonly off?: readonly string[]
    /* For the flat map */
    readonly loop?: { readonly discs: readonly number[] }
}
/* Any star in star-looks.json. It can't change while a star wears it, so a changed star needs a new object. Rings aren't drawn. */
export type AnyStar =
    | (CoronaEntry & Shared & { readonly type: 'star' })
    | (DeadEntry & Shared & { readonly type: 'deadStar' })
    | (PulsarEntry & Shared & { readonly type: 'pulsar' })

export interface Star {
    /* A ball of radius 1 with everything around it. Place it and scale it from a parent, because its rotation comes from the entry.
       Its light needs an opaque background. */
    group: Three.Group
    /* Settles once its shaders' files are in */
    ready: Promise<unknown>
    /* Builds its shaders before the star shows, so that no frame waits for them. Call it at once, and add the group when it resolves.
       It rejects when a shader fails, and then the star is only good for dispose(). A pulsar goes on without failed layers, unless all fail, and any star goes on
       without its prominences. It gives back false when such a part failed. */
    prepare: (host: Host, options?: {
        /* Builds the prominences too, which otherwise start at 66 pixels across */
        readonly flames?: boolean
    }) => Promise<boolean>
    /* Call it every frame, after the camera's matrixWorld is up to date, but not while the camera is inside the ball, where nothing shows.
       `height` is the picture's height in device pixels. */
    update: (seconds: number, camera: Three.PerspectiveCamera, height: number, options?: {
        /* For anyone who asked for less motion */
        readonly calm?: boolean
        /* How many big near stars are in view, which get fewer samples each */
        readonly crowd?: number
        /* The unit axis it spins on, in its parent's frame, instead of the entry's Tilt and Tip */
        readonly axis?: Point | null
        /* Seconds since the last frame, which a pulsar's spin blurs over. Without it, the steps of `seconds` count. */
        readonly delta?: number
    }) => {
        /* Pixels across the ball. A pulsar gives its field's. */
        across: number
        share: number
        /* Its size from the pulse, near 1. A pulsar has none. */
        swell?: number
    }
    /* Both 0–1: how much of it shows from under a far picture on top, which a pulsar ignores, and how bright it is */
    fade: (share: number, light?: number) => void
    /* Starts the surface and the corona from the moment that the far picture holds; the star's rotation goes on */
    restart: () => void
    /* Gives its meshes orders from `from` up to `from` + `width`, and `layer` to its groups. Near stars go from far to near, so that one's corona blends over the next. */
    order: (from: number, width: number, layer: number) => void
    dispose: () => void
}
/* A finished star from one entry. It loads only the look and the corona that it wears, and prominences from 66 pixels up, or when prepare() asks for `flames`.
   Stars that share a wardrobe pass their shaders on. */
export declare const createStar: (THREE: ThreeModule, entry: AnyStar, options?: { readonly wardrobe?: Wardrobe | null }) => Star

/* Seconds in one of the star's loops */
export declare const loopOf: (entry: Exclude<AnyStar, PulsarEntry>) => number
/* Turns a star as Star.update() does: by its pose, or with `axis` around that instead of the pose's Tilt and Tip */
export declare const createTurner: (THREE: ThreeModule) => (rotation: Three.Quaternion, entry: Exclude<AnyStar, PulsarEntry>, seconds: number, axis?: Point | null) => Three.Quaternion
/* The seconds that stars show, which stop while `calm` is set */
export declare const createClock: () => (seconds: number, calm: boolean) => number
