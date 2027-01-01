import type { Group, PerspectiveCamera, RenderTarget, Scene, WebGPURenderer } from 'three/webgpu'
import type { FarStars } from './far.js'
import type { Saved } from './saved.js'
import type { AnyStar, Point, Star, ThreeModule } from './star.js'
import type { Wardrobe } from './wardrobe.js'

/* The field reads everything but `entry` again on every frame, so change it in place */
export interface FieldSource {
    readonly entry: AnyStar
    position: Point
    /* In the scene's units */
    radius: number
    /* The unit axis it spins on, straight up without one. The entry's Tilt and Tip don't count here. See axisOf(). */
    axis?: Point | null
    /* 0–1. At 0 a star is gone, and its near star builds only as load()'s `first`. Its far picture builds anyway. */
    light?: number
}
export interface FieldStar {
    readonly entry: AnyStar
    readonly near: Star | null
    /* `failed`: a shader or file of its near star failed. Its far picture stays up, but a pulsar has none.
       Another load() tries again, but some browsers remember a failed file for as long as the page is open. */
    readonly state: 'far' | 'building' | 'ready' | 'near' | 'failed'
    /* 0–1, how much the far picture covers, before easing. A pulsar's stays 1. */
    readonly share: number
    /* Pixels across the ball, or across a pulsar's field */
    readonly across: number
}
export interface StarField {
    group: Group
    far: FarStars
    stars: readonly FieldStar[]
    wardrobe: Wardrobe
    /* Lights up the stars, the biggest on screen first, and resolves once `shown` has run for each. A pulsar that isn't `first` comes later.
       It gives back the places of stars that a failed shader cost some detail, a pulsar's only as `first`, and another call tries them again. It rejects only if the shader that all far stars share fails.
       A call while another one runs joins it: its `first` counts, and its `shown` isn't called. */
    load: (camera: PerspectiveCamera, scene: Scene, shown?: (index: number) => void, options?: {
        /* The place of the star that the view opens on. Its near star, flames included, is ready when this resolves, and shows with no fade. If a shader of it fails, the result holds its place. */
        readonly first?: number | null
    }) => Promise<number[]>
    /* After load(), a hint that someone looks at this star or flies to it: it builds next, flames and live corona included, and keeps its near star at any distance. It gives back whether that is whole and ready.
       A second hint replaces the first, and null only drops it. That also drops a live corona that only the hint asked for, and an unfinished near star that is small on screen, except a pulsar's. A hint gives back false when its near star dropped out, when the star has no light, and after dispose().
       Until the camera has rested at the hinted star, any other star builds only from 160 pixels across, or once the camera holds still. */
    focus: (index: number | null) => Promise<boolean>
    /* After load(): builds every live corona that hasn't failed since, then the near shaders of every star with light, the biggest first and pulsars last. It gives back the places of the stars that lost something, and rejects when a running load() does.
       Firefox stops for each shader, up to 0.4 s on a first visit, so there it belongs behind a loading screen or nowhere. */
    warm: (options?: {
        /* Parts to build at a time, such as one ball or one corona, 1 by default. Infinity is fastest, but it can stop the picture for seconds. */
        readonly atOnce?: number
    }) => Promise<number[]>
    /* Call it every frame before the scene is drawn, outside of any pass, because it draws small pictures itself. `seconds` is the scene's clock, which may stop or jump, and `height` is in device pixels.
       It builds a near star past 42 pixels across, its prominences past 66, and a pulsar with light once load() is done, one star at a time.
       Once the camera has held still for 0.25 s and nothing else builds, it also builds the prominences' shared shader, and then live coronas from 20 pixels across, unless `calm`.
       load() and warm() don't need it, and where the browser has scheduler.yield() they go on in a hidden tab too. */
    update: (seconds: number, camera: PerspectiveCamera, height: number, scene: Scene, options?: {
        /* Real seconds since the last frame, at most 0.1 of them. Without it, the field takes the time itself. */
        readonly delta?: number | null
        /* The stars stand still */
        readonly calm?: boolean
    }) => void
    /* At any time. A running load() then resolves at once and calls nothing more. */
    dispose: () => void
}
/* Far stars are cards in one draw call, or a few when near stars stand between them.
   With a renderer whose output color space is LinearSRGBColorSpace, they write finished screen colors; see ../light.d.ts. */
export declare const createStarField: (THREE: ThreeModule, renderer: WebGPURenderer, stars: readonly FieldSource[], options?: {
    /* What the scene is drawn into; null is the canvas */
    readonly target?: RenderTarget | null
    /* Every mesh's renderOrder lies from here up to 1 more, and every group has this one */
    readonly order?: number
    /* From loadSaved(), or its promise. load() bakes a star that isn't in them, and every star when the promise rejects. */
    readonly saved?: Saved | Promise<Saved | null> | null
}) => StarField
