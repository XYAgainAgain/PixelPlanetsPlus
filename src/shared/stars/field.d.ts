import type { Group, PerspectiveCamera, RenderTarget, Scene, WebGPURenderer } from 'three/webgpu'
import type { FarStars } from './far.js'
import type { Saved } from './saved.js'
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
    /* 0–1. At 0 a star is gone, and only load() builds its near star, when it is `first`. Its far picture gets built anyway, so that it can light up at once. */
    light?: number
}
export interface FieldStar {
    readonly entry: AnyStar
    readonly near: Star | null
    /* `failed` is a near star whose shaders didn't build or whose files didn't load. Its far picture stays up, and a pulsar, which has none, doesn't show at all.
       Another load() tries again, but some browsers remember a file that failed for as long as the page is open. */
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
    /* Lights up the stars, the biggest on screen first, and resolves once `shown` has run for each. Only a pulsar comes later: unless it is `first`, its shaders start only after the far pictures and the `first` star.
       A shader that fails costs only the stars that need it some detail, and it goes to the console. This gives back the places of those stars in the list,
       and another call tries them again. A pulsar that fails isn't among them unless it is `first`. It rejects only if the shader that all far stars share fails.
       A call while another one runs joins it. Its `first` still counts, but its `shown` isn't called. */
    load: (camera: PerspectiveCamera, scene: Scene, shown?: (index: number) => void, options?: {
        /* The place of the star that the view opens on. Its near star, flames included, is ready when this resolves, and it shows at once with no fade.
           When a shader of it fails, prominences included, the result holds its place. */
        readonly first?: number | null
    }) => Promise<number[]>
    /* After load(), a hint that someone looks at this star or flies to it: it builds next, flames and live far corona included, and ahead of everything but the star that load() opens on.
       It gives back whether the near star is whole and ready, so a flight may wait for it, but needn't. Files load at once. A second hint replaces the first, and null only drops it.
       Dropping a hint also drops a live corona that only the hint asked for, and an unfinished near star that is small on screen, except a pulsar's. A hint whose near star dropped out gives back false, and so does dispose().
       A hinted star keeps its near star at any distance. A star with no light builds nothing.
       Until the camera has rested at the hinted star, any other star that it passes builds only from 160 pixels across, or once the camera holds still. */
    focus: (index: number | null) => Promise<boolean>
    /* After load(): swaps each saved corona for a live one, except where that failed since the last load(), then builds the near shaders of every star with light but the pulsars, the biggest first. It gives back the places of the stars that lost something.
       Chromium draws on while it builds. Firefox stops for each shader, up to 0.4 s on a first visit, so there it belongs behind a loading screen or nowhere.
       Without this call, update() builds what is needed. warm() rejects when a running load() does. */
    warm: (options?: {
        /* Parts to build at a time, such as one ball or one corona, 1 by default. Infinity is fastest behind a loading screen, but it can stop the picture for seconds. */
        readonly atOnce?: number
    }) => Promise<number[]>
    /* Call it every frame before the scene is drawn, outside of any pass, because it draws small pictures itself.
       It starts these builds: the near shaders of a star in view when its ball grows past 42 pixels, its prominences past 66, and a pulsar with light once load() is done. Near stars and pulsars build one at a time.
       Once the camera has held still for 0.25 s, and no load(), warm(), or new near star is building, it also starts one at a time: the prominences' shader, which all stars share, and then
       a live corona for the biggest star in view that has a saved one, from 20 pixels across, unless `calm`. Until then a saved corona holds still.
       Between calls, only shaders that were already asked for go on building. load() and warm() don't need it, and where the browser has scheduler.yield() they go on in a hidden tab too.
       `seconds` is the scene's clock, which may stop or jump. `height` is the picture's height in device pixels. */
    update: (seconds: number, camera: PerspectiveCamera, height: number, scene: Scene, options?: {
        /* Real seconds since the last frame, for every fade and for how long the camera has held still. Without it, the field takes the time itself. At most 0.1 s of a frame counts. */
        readonly delta?: number | null
        /* The stars stand still */
        readonly calm?: boolean
    }) => void
    /* At any time, even while load() runs, which then resolves at once and calls nothing more. */
    dispose: () => void
}
/* A galaxy's stars: far ones as cards in one draw call, or a few when near stars stand between them, and near ones built in the background as the camera comes close.
   With a renderer whose output color space is LinearSRGBColorSpace, they write finished screen colors; see ../light.d.ts. */
export declare const createStarField: (THREE: ThreeModule, renderer: WebGPURenderer, stars: readonly FieldSource[], options?: {
    /* What the scene is drawn into, or null for the canvas */
    readonly target?: RenderTarget | null
    /* Every mesh's renderOrder lies from here up to 1 more, and every group has this one */
    readonly order?: number
    /* Far pictures from loadSaved(), or its promise. A star that isn't in them is baked at load(), and so is every star when the promise rejects. */
    readonly saved?: Saved | Promise<Saved | null> | null
}) => StarField
