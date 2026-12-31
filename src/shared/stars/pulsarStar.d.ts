import type { Group, Mesh, PerspectiveCamera } from 'three/webgpu'
import type { PulsarEntry } from '../pulsar/entry.js'
import type { Point, ThreeModule } from './star.js'

/* A whole pulsar, scaled to a ball of radius 1 */
export declare const make: (THREE: ThreeModule, entry: PulsarEntry) => {
    readonly group: Group
    /* In drawing order */
    readonly meshes: readonly Mesh[]
    /* The options and the result are those of Star.update(), and `light` is 0–1 */
    readonly write: (seconds: number, camera: PerspectiveCamera, height: number, options: { readonly light: number, readonly calm: boolean, readonly axis: Point | null, readonly delta?: number }) => { across: number, share: number }
    readonly dispose: () => void
}
