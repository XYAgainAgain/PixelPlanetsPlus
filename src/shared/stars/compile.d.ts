import type { Camera, Object3D, RenderTarget, Scene, WebGPURenderer } from 'three/webgpu'

/* What draws the stars: shaders are built for this scene and for the target it is drawn into, or null for the canvas */
export interface Host {
    readonly renderer: WebGPURenderer
    readonly camera: Camera
    readonly scene: Scene
    readonly target?: RenderTarget | null
}
/* Builds what the first picture of `object` needs, hidden parts included, and leaves the renderer as it was.
   Rejects when a shader fails to build, on the GPU too. That check wraps private parts of three.js r188 on the host's renderer, and is skipped where they are missing. */
export declare const compileFor: (host: Host, object: Object3D) => Promise<void>
/* The same check for a compileAsync() into `target` that `start` calls at once */
export declare const checked: (renderer: WebGPURenderer, object: Object3D, target: RenderTarget | null, start: () => Promise<unknown>) => Promise<void>
