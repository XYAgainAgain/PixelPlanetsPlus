import {
    CustomBlending,
    LinearSRGBColorSpace,
    Mesh,
    OneMinusSrcAlphaFactor,
    PerspectiveCamera,
    RenderTarget,
    Scene,
    ZeroFactor,
    type Material,
    type Object3D,
    type WebGPURenderer,
} from 'three/webgpu'
import { GpuLostError, buildFailed, watchGpuErrors, type GpuBackend, type GpuHost } from '../gpu'
import { Color } from '../palette'
import { PLANET_FACTORIES, createPlanet, loadPlanet, type FrameTiming, type PlanetRuntime } from '../tsl/registry'
import { DEFAULT_LOOK, MAX_RINGS } from '../tsl/settings'
import { PLANETS, type LayerValues } from '../tsl/values'
import { DISK_FAR, extraPasses } from './contract'
import { bodyFrameExtent, canonicalFrameSize, tiltRadians } from './layout'
import { ditherModeOf, lightsOf } from './sceneLook'
import { abortable, submitWhilePending } from './serialQueue'
import { phaseFalls, ringLoops } from './timing'
import { isBodysDisk } from '../tsl/star/family'
import type { RenderProgress, SceneRecipeV3 } from './types'

export { bodyLocalToLightUv, lightUvToBodyLocal } from './layout'

export type ExportBackend = GpuBackend

// Must not match any type's layer id
const ringLayerId = (index: number): string => `Ring ${index + 1}`
export type RenderProgressListener = (progress: RenderProgress) => void

const exportRenderError = (details: string, technical?: string): Error => Object.assign(
    new Error('Something went wrong while rendering the export.'),
    { cause: new Error(technical ?? details), details },
)

export interface ExportFrame {
    width: number
    height: number
    pixels: Uint8ClampedArray
}

export interface RenderFrameOptions {
    requestId: string
    signal?: AbortSignal
    onProgress?: RenderProgressListener
    // Overrides the session's timing for this frame; null renders a still.
    timing?: FrameTiming | null
    tile?: { x: number, y: number }
}

export interface ExportSession {
    readonly recipe: SceneRecipeV3
    readonly backend: ExportBackend
    readonly generation: number
    readonly width: number
    readonly height: number
    /* A still's phase is in live units; an animation frame's counts planet loops. */
    renderFrame: (phase: number, options: RenderFrameOptions) => Promise<ExportFrame>
    setIsolatedLayer: (layerId: string | null) => void
    visibleLayerIds: () => readonly string[]
    dispose: () => void
}

export interface CreateExportSessionOptions {
    signal?: AbortSignal
    tileSide?: number
    previewSide?: number
    // Without it, every frame is a still
    timing?: FrameTiming
}

const throwIfAborted = (signal?: AbortSignal): void => {
    if (signal?.aborted) throw signal.reason ?? new DOMException('The export was canceled.', 'AbortError')
}

const applyLights = (runtime: PlanetRuntime, recipe: SceneRecipeV3): void => {
    const lights = lightsOf(recipe)
    if (lights) runtime.lights?.set(lights)
}

const applyRecipe = (runtime: PlanetRuntime, recipe: SceneRecipeV3): void => {
    runtime.pixels.value = recipe.pixels
    runtime.rotation.value = tiltRadians(recipe.body.rotation)
    runtime.setDither(ditherModeOf(recipe))
    runtime.setLook(recipe.look ?? DEFAULT_LOOK)
    runtime.palette.setColors(recipe.palette.flat().map(Color.fromHex))

    const layerIndices = new Map(runtime.metadata.layers.map((layer, index) => [layer.node, index]))
    for (const layer of recipe.layers) {
        const index = layerIndices.get(layer.id)
        if (index === undefined) throw new Error(`unknown ${runtime.metadata.name} layer: ${layer.id}`)
        runtime.setLayerVisible(index, layer.visible)
    }

    applyLights(runtime, recipe)
}

const straightenReadback = (
    source: Uint8Array,
    width: number,
    height: number,
    flipY: boolean,
): Uint8ClampedArray => {
    const rowBytes = width * 4
    // WebGPU readbacks can pad each row to its required 256-byte alignment.
    const rowStride = height > 1 ? (source.byteLength - rowBytes) / (height - 1) : rowBytes
    if (!Number.isInteger(rowStride / 4) || rowStride < rowBytes) {
        throw exportRenderError(`Invalid RGBA8 readback layout: ${source.byteLength} bytes for ${width}x${height}.`)
    }
    const output = new Uint8ClampedArray(rowBytes * height)
    const sourceTexels = new Uint32Array(source.buffer, source.byteOffset, source.byteLength / 4)
    const outputTexels = new Uint32Array(output.buffer)
    for (let sourceY = 0; sourceY < height; sourceY += 1) {
        const targetY = flipY ? height - sourceY - 1 : sourceY
        for (let x = 0; x < width; x += 1) {
            const sourceTexel = sourceY * rowStride / 4 + x
            const targetTexel = targetY * width + x
            const alpha = source[sourceTexel * 4 + 3]!
            if (alpha === 0) continue
            if (alpha === 255) {
                outputTexels[targetTexel] = sourceTexels[sourceTexel]!
                continue
            }
            const sourceOffset = sourceTexel * 4
            const targetOffset = targetTexel * 4
            output[targetOffset + 3] = alpha
            // Readback is premultiplied
            const scale = 255 / alpha
            output[targetOffset] = Math.round(source[sourceOffset]! * scale)
            output[targetOffset + 1] = Math.round(source[sourceOffset + 1]! * scale)
            output[targetOffset + 2] = Math.round(source[sourceOffset + 2]! * scale)
        }
    }
    return output
}

/* Firefox notices finished GPU work only on a 100 ms timer unless something is submitted (Bugzilla 1870699); the live loop is frozen during exports. */
const nudgeWhilePending = (renderer: WebGPURenderer, pending: Promise<unknown>, lost: AbortSignal): void => {
    const device = (renderer.backend as unknown as { device?: { queue: { submit: (buffers: []) => void } } }).device
    if (device) submitWhilePending(() => { device.queue.submit([]) }, pending, lost, 5)
}

/* A world's sizes need its code, as its shaders do */
export const loadWorld = async ({ celestialType, knobs }: SceneRecipeV3, signal?: AbortSignal): Promise<void> => {
    throwIfAborted(signal)
    await loadPlanet(celestialType, knobs?.rings, knobs?.group)
    throwIfAborted(signal)
}

export const createExportSession = async (
    recipe: SceneRecipeV3,
    gpu: GpuHost,
    options: CreateExportSessionOptions = {},
): Promise<ExportSession> => {
    await loadWorld(recipe, options.signal)
    const planetName = PLANETS[recipe.celestialType].name
    const factory = PLANET_FACTORIES.find((entry) => entry.metadata.name === planetName)
    if (!factory) throw new Error(`unknown celestial body: ${recipe.celestialType}`)
    const context = gpu.current()
    throwIfAborted(context.lost)
    const width = canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs, recipe.seed)
    const height = width
    const side = options.tileSide ?? options.previewSide ?? width
    let runtime: PlanetRuntime | undefined
    let target: RenderTarget | undefined

    try {
        runtime = createPlanet(planetName, recipe.seed, recipe.knobs)
        applyRecipe(runtime, recipe)
        const extraNames = extraPasses(recipe)
        const extras = runtime.group.children.filter(({ name, visible }) => visible && extraNames.includes(name))
        const layerShown = ({ node, follows }: LayerValues): boolean => recipe.layers.find(({ id }) => id === (follows ?? node))?.visible !== false
        if (runtime.solid) await abortable(abortable(runtime.solid.ready(), options.signal), context.lost)

        const scene = new Scene()
        const camera = new PerspectiveCamera(75, 1, 0.1, 100000)
        camera.position.z = 1
        const cameraHeight = 2 * Math.tan((camera.fov * Math.PI) / 360)
        runtime.group.scale.setScalar(cameraHeight / bodyFrameExtent(runtime.metadata, recipe.pixels, recipe.knobs, recipe.seed))
        scene.add(runtime.group)

        target = new RenderTarget(side, side, { depthBuffer: runtime.depthBuffer(), stencilBuffer: false })
        target.texture.colorSpace = LinearSRGBColorSpace
        let disposed = false
        let disposeRequested = false
        const disposedError = (): Error => new Error('The export session has been disposed.')
        const lostError = (): unknown => context.lost.reason ?? new GpuLostError()

        const destroy = (): void => {
            if (disposed) return
            disposed = true
            target?.dispose()
            runtime!.dispose()
            target = undefined
            runtime = undefined
        }

        // Deferred while live: three.js's readback uses the target after a canceled caller stops waiting
        const dispose = (): void => {
            if (disposeRequested) return
            disposeRequested = true
            if (context.lost.aborted) destroy()
            else void context.queue.idle().then(destroy)
        }

        // Read in the render's turn only: a later read can see a live build's verdict on a shared pipeline.
        const failedLayer = (renderer: WebGPURenderer): Mesh | null => {
            let found: Mesh | null = null
            scene.traverse((object) => {
                if (found || !(object instanceof Mesh)) return
                const materials: object[] = Array.isArray(object.material) ? object.material : [object.material]
                if (materials.some((material) => buildFailed(renderer, material))) found = object
            })
            return found
        }

        const painted = new Map<Material, Pick<Material, 'blending' | 'blendSrc' | 'blendDst'>>()
        /* Stars behind a pass erase what they cover, so a glow that a partner interrupts stays interrupted */
        const cutOut = (star: Object3D, erases: boolean): void => {
            star.traverse((mesh) => {
                if (!(mesh instanceof Mesh)) return
                const material = mesh.material as Material
                if (!painted.has(material)) painted.set(material, { blending: material.blending, blendSrc: material.blendSrc, blendDst: material.blendDst })
                Object.assign(material, erases ? { blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcAlphaFactor } : painted.get(material))
            })
        }

        // In drawing order, so stacking the passes as listed rebuilds the body
        const passIds = (): string[] => {
            const { metadata, ring, group, knobs } = runtime!
            const ringIds = (knobs().rings ?? []).flatMap((spec, index) => spec.on && !isBodysDisk(recipe.celestialType, spec) ? [ringLayerId(index)] : [])
            // Back to front at the last frame's phase
            if (recipe.knobs?.group) return [...[...extras].sort((a, b) => a.renderOrder - b.renderOrder).map(({ name }) => name), ...ringIds]
            return [
                ...metadata.layers.flatMap((layer, index) => {
                    const child = group.children[index]
                    return child && layerShown(layer) ? [{ id: layer.node, order: child.renderOrder }] : []
                }),
                // The far half goes under the other passes, bar a Dead Star's Glow
                ...extras.map(({ name, renderOrder }) => ({ id: name, order: name === DISK_FAR ? -1 : renderOrder })),
                ...(ring ? ringIds.map((id) => ({ id, order: ring.object.renderOrder })) : []),
            ].sort((a, b) => a.order - b.order).map(({ id }) => id)
        }

        return {
            recipe,
            backend: context.backend,
            generation: context.generation,
            width,
            height,
            setIsolatedLayer: (layerId) => {
                if (disposeRequested) throw disposedError()
                const { metadata, group, ring } = runtime!
                const passes = passIds()
                const place = layerId === null ? -1 : passes.indexOf(layerId)
                if (layerId !== null && place < 0) throw new Error(`unknown ${metadata.name} layer: ${layerId}`)
                const selected = Array.from({ length: MAX_RINGS }, (_, index) => ringLayerId(index)).indexOf(layerId ?? '')
                if (recipe.knobs?.group) {
                    runtime!.star?.showRings?.(place < 0 ? undefined : selected < 0 ? null : selected)
                    extras.forEach((star) => {
                        const rank = passes.indexOf(star.name)
                        // A ring meets the stars' depth, not their pictures
                        star.visible = place < 0 || (selected < 0 && rank <= place)
                        cutOut(star, rank < place)
                    })
                    return
                }
                // Drawn for their depth alone
                const below = metadata.cutPasses ? passes.slice(0, Math.max(0, place)) : []
                const show = (object: Object3D, id: string): void => {
                    object.visible = passes.includes(id) && (layerId === null || id === layerId)
                    if (metadata.cutPasses) object.traverse((mesh) => {
                        if (!(mesh instanceof Mesh)) return
                        const material = mesh.material as Material
                        material.colorWrite = !below.includes(id)
                        if (material.depthWrite && !material.colorWrite) object.visible = true
                    })
                }
                metadata.layers.forEach(({ node }, index) => { show(group.children[index]!, node) })
                for (const extra of extras) show(extra, extra.name)
                const cuts = below.some((id) => id.startsWith('Ring '))
                ring?.setRingHidden(layerId !== null && selected < 0 && !cuts, selected >= 0 ? selected : cuts ? MAX_RINGS : undefined, metadata.cutPasses && layerId !== null)
            },
            visibleLayerIds: passIds,
            renderFrame: async (phase, frameOptions) => {
                if (disposeRequested) throw disposedError()
                throwIfAborted(frameOptions.signal)
                if (context.lost.aborted || gpu.current() !== context) throw lostError()
                const { tile } = frameOptions
                if (Boolean(tile) !== (options.tileSide !== undefined)) throw new Error('Invalid export tile request.')
                // The queue must see device loss, so a waiter that gives up hands its slot on in order.
                const waiting = frameOptions.signal ? AbortSignal.any([frameOptions.signal, context.lost]) : context.lost
                const release = await context.queue.acquire(waiting)
                let readbackWork: Promise<unknown> | null = null
                try {
                    if (disposeRequested) throw disposedError()
                    throwIfAborted(frameOptions.signal)
                    throwIfAborted(context.lost)
                    frameOptions.onProgress?.({ requestId: frameOptions.requestId, stage: 'render', completed: 0, total: 1 })

                    const { renderer } = context
                    const activeRuntime = runtime!
                    const timing = frameOptions.timing === undefined ? options.timing : frameOptions.timing ?? undefined
                    activeRuntime.rotation.value = 0
                    activeRuntime.star?.setRingClock(recipe.body.ringClock)
                    activeRuntime.pulse?.(timing ? phaseFalls(recipe.export) : recipe.export.counterclockwise === true, 0)
                    if (timing) activeRuntime.setExportPhase(phase, ringLoops(recipe))
                    else activeRuntime.setStillPhase(phase)
                    activeRuntime.rotation.value += tiltRadians(recipe.body.rotation)
                    // Reapplied per frame: the preview session mutates recipe.body between renders.
                    applyLights(activeRuntime, recipe)
                    /* Everything submits in this one turn, so the scopes catch only this frame's pipeline errors. */
                    const closeScopes = watchGpuErrors(renderer)
                    let broken: Mesh | null = null
                    let scoped: Promise<string | null>
                    try {
                        if (tile) camera.setViewOffset(width, height, tile.x, tile.y, side, side)
                        activeRuntime.prepareFrame?.(renderer, camera, side, timing, false, tile ? side : undefined)
                        renderer.setClearColor(0x000000, 0)
                        renderer.setRenderTarget(target!)
                        try {
                            renderer.clear()
                            renderer.render(scene, camera)
                        } finally {
                            renderer.setRenderTarget(null)
                        }
                        // three.js skips a layer whose pipeline failed, which raises no error
                        broken = failedLayer(renderer)
                    } finally {
                        scoped = closeScopes()
                    }
                    const pending = renderer.readRenderTargetPixelsAsync(target!, 0, 0, side, side)
                    readbackWork = pending
                    void pending.then(release, release)
                    nudgeWhilePending(renderer, pending, context.lost)
                    const readback = await abortable(abortable(pending, frameOptions.signal), context.lost)
                    throwIfAborted(frameOptions.signal)
                    if (!(readback instanceof Uint8Array)) {
                        throw exportRenderError(`Expected RGBA8 readback, received ${readback.constructor.name}.`)
                    }
                    const gpuError = await abortable(abortable(scoped, frameOptions.signal), context.lost)
                    if (disposeRequested) throw disposedError()
                    throwIfAborted(frameOptions.signal)
                    throwIfAborted(context.lost)
                    if (broken || gpuError !== null) {
                        throw exportRenderError(`A shader failed to build for ${planetName} (${broken?.name || 'unnamed layer'}).`, gpuError ?? undefined)
                    }
                    const pixels = straightenReadback(readback, side, side, context.backend === 'webgl')
                    frameOptions.onProgress?.({ requestId: frameOptions.requestId, stage: 'render', completed: 1, total: 1 })
                    return { width: side, height: side, pixels }
                } finally {
                    if (!readbackWork) release()
                }
            },
            dispose,
        }
    } catch (error) {
        target?.dispose()
        runtime?.dispose()
        throw error
    }
}
