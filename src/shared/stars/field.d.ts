import type { Group, PerspectiveCamera, RenderTarget, Scene, WebGPURenderer } from 'three/webgpu'
import type { FarStars } from './far.js'
import type { AnyStar, Point, Star, ThreeModule } from './star.js'
import type { Wardrobe } from './wardrobe.js'

/* One star, as the host keeps it. The field reads everything but `entry` again on every frame, so change it in place. */
export interface FieldSource {
    readonly entry: AnyStar
    position: Point
    /* The ball's, in the scene's units */
    radius: number
    /* The unit axis it spins on, straight up without one. The entry's Tilt and Tip belong to its flat picture and don't count here. See axisOf(). */
    axis?: Point | null
    /* 0–1. At 0 a star is gone, and its near star doesn't get built. Its far picture does, so that it can light up at once. */
    light?: number
}
export interface FieldStar {
    readonly entry: AnyStar
    readonly near: Star | null
    /* `failed` is a near star whose shaders didn't build: the far picture stays up until another load() */
    readonly state: 'far' | 'building' | 'ready' | 'near' | 'failed'
    /* 0–1, how much the far picture covers */
    readonly share: number
    /* Pixels across the ball, or across a pulsar's field */
    readonly across: number
}
export interface StarField {
    group: Group
    far: FarStars
    stars: readonly FieldStar[]
    wardrobe: Wardrobe
    /* Lights up the stars one by one. It also builds the near shaders of every star with light, because Firefox stops drawing while it builds one.
       A shader that fails costs only the stars that need it some detail, and it goes to the console. This gives back the places of those stars in the list,
       and another call tries them again. It rejects only if the shader that all far stars share fails. */
    load: (camera: PerspectiveCamera, scene: Scene, shown?: (index: number) => void) => Promise<number[]>
    /* Call it every frame before the scene is drawn, outside of any pass, because it draws a small picture itself.
       `seconds` is the scene's clock, which may stop or jump. `height` is the picture's height in device pixels. */
    update: (seconds: number, camera: PerspectiveCamera, height: number, scene: Scene, options?: {
        /* Real seconds since the last frame, for every fade. Without it, the field takes the time itself. */
        readonly delta?: number | null
        /* The stars stand still */
        readonly calm?: boolean
    }) => void
    /* At any time, even while load() runs, which then resolves and calls nothing more. */
    dispose: () => void
}
/* A galaxy's stars: far ones as cards in one draw call, or a few when near stars stand between them, and near ones built in the background as the camera comes close.
   With a renderer whose output color space is LinearSRGBColorSpace, they write finished screen colors; see ../light.d.ts. */
export declare const createStarField: (THREE: ThreeModule, renderer: WebGPURenderer, stars: readonly FieldSource[], options?: {
    /* What the scene is drawn into, or null for the canvas */
    readonly target?: RenderTarget | null
    /* Every mesh's renderOrder lies from here up to 1 more, and every group has this one */
    readonly order?: number
}) => StarField
