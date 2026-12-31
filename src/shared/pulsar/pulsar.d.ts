import type { Camera, Group } from 'three/webgpu'
import type { PulsarEntry } from './entry.js'

export interface PulsarOptions {
    /* 0–1: how much a beam dims near the eye, within about a third of the field's radius. At 0, a beam that crosses the camera whites out the screen. */
    dimming?: number
    /* The pulsar's width on screen in pixels, beams included. Below the first, a card stands in for the lines, the arcs, and the ball. The hourglass draws at every size. */
    fade?: readonly [number, number]
    /* The first renderOrder; it takes 16. Everything but the ball is transparent and writes no depth. */
    order?: number
}

/* A whole pulsar from one entry in star-looks.json. It needs three.js's mesh, geometry, and material classes.
   Lengths are body widths, so scale the group. update() overwrites group.rotation with the entry's pose and the sway, so turn a parent instead. */
export declare const createPulsar: (entry: PulsarEntry, options?: PulsarOptions) => {
    group: Group
    /* Call it once for every frame drawn, with a perspective camera whose matrixWorld is up to date. `height` is the picture's height in device pixels.
       The clock may pause, jump, and run backward. The spin blurs over the time since the last call, at least 1/60 s, or over the entry's `shutter` where that is longer; a shutter under 4 is a share of that time.
       `open` replaces that time, in seconds. It counts for 1/15 s at most, and not at all in a step of 1/2 s or more, which is a jump. */
    update: (seconds: number, camera: Camera, height: number, options?: { readonly calm?: boolean, readonly open?: number }) => {
        /* Its width on screen in pixels, and the near version's share, 0–1 */
        across: number
        share: number
    }
    dispose: () => void
}
