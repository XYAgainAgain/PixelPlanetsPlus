import type { BufferGeometry, NodeMaterial, Scene, Texture, Vector3, WebGPURenderer } from 'three/webgpu'
import type { CoronaShape } from '../star/corona/types.js'
import type { Parts } from './looks.js'
import type { Saved } from './saved.js'
import type { AnyStar, ThreeModule } from './star.js'

/* What the files of the live bakes build with */
export interface BakeKit {
    readonly THREE: ThreeModule
    /* A scene of one mesh, whose material goes with the bake */
    readonly sceneOf: (geometry: BufferGeometry, nodes: Partial<NodeMaterial>) => Scene
    readonly quad: BufferGeometry
    /* A geometry that all bakes share, made on its first use */
    readonly shape: (name: string, make: () => BufferGeometry) => BufferGeometry
    readonly nothing: Scene
}
export type BakeGround<Part, Looks> = (kit: BakeKit, part: Part, looks: Looks) => { readonly scene: Scene, readonly write: (entry: AnyStar) => void }
export type BakeRim<Part, Looks> = (kit: BakeKit, part: Part, looks: Looks) => { readonly scenes: readonly [behind: Scene, front: Scene], readonly write: (entry: AnyStar, at: Vector3, turning: number) => void } & Partial<Pick<CoronaShape, 'front'>>

/* The shaders that bake one star. Stars with the same parts share them. When one fails to build, `whole` is false, the ground is one plain color or the rim is null, and the next prepare() tries again. */
export interface Baked { readonly ground: object | null, readonly rim: Partial<Pick<CoronaShape, 'front'>> | null, readonly back: boolean, readonly whole: boolean }
export interface Baker {
    /* One layer per star, from starMap() or from a Dead Star's surface */
    grounds: Texture
    /* Two layers per star, behind and in front: once around the edge, and from the lowest height to the highest */
    rims: Texture
    prepare: (parts: Parts) => Promise<Baked>
    /* From a saved picture, or null for a star that isn't in it. That corona holds still, so liveRim() should replace it.
       A corona with big arms is built live at once, and `whole` is false when the saved one had to stand in for it. */
    prepareSaved: (saved: Saved | null, entry: AnyStar, parts: Parts, layer: number) => Promise<Baked | null>
    /* The corona's shaders alone. Null for a star without a corona or a glow, and when they fail, and then the error is in `lost`. */
    liveRim: (parts: Parts, lost: unknown[]) => Promise<Baked['rim']>
    /* Loads the files that liveRim() needs */
    fetchRim: (parts: Parts) => Promise<void>
    /* Frees what only the grounds needed. Of the saved picture, `keepSaved` keeps the coronas, a fifth of its memory. Anything asked for later is built again.
       It gives back false while it still draws from the whole picture, because the copy failed. */
    tidy: (keepSaved: boolean) => boolean
    /* Builds nothing more from here on */
    stop: () => void
    /* Runs once no shader is being built that reads the saved picture or the palette */
    after: (run: () => void) => void
    drawGround: (baked: Baked, entry: AnyStar, layer: number) => void
    /* Call it after any drawGround(), for the smaller copies */
    finishGrounds: () => void
    /* `at` is the camera in the star's frame, `turning` the star's rotations so far, and `across` its size on screen in pixels.
       `shown` is 0–1, how much of the rim shows over `baked.was`, the rim before it. */
    drawRim: (baked: Baked & { readonly was?: Baked['rim'] }, entry: AnyStar, layer: number, at: Vector3, turning: number, across: number, shown?: number) => void
    dispose: () => void
}
/* `palette` is a row of 7 colors per star, which only saved pictures need */
export declare const createBaker: (THREE: ThreeModule, renderer: WebGPURenderer, count: number, palette?: Texture | null) => Baker
