import type { WebGPURenderer } from 'three/webgpu'
import { createSerialQueue, type SerialQueue } from './export/serialQueue'

// Keeps preflight identical on both backends.
export const TEXTURE_CEILING = 8192
// WebGL2's guaranteed minimum
const UNKNOWN_LIMIT = 2048

export type GpuBackend = 'webgpu' | 'webgl'

export const clampTextureLimit = (deviceLimit: unknown): number =>
    typeof deviceLimit === 'number' && Number.isFinite(deviceLimit) && deviceLimit >= 1
        ? Math.min(Math.floor(deviceLimit), TEXTURE_CEILING)
        : UNKNOWN_LIMIT

export const readTextureLimit = (renderer: WebGPURenderer): number => {
    try {
        const backend = renderer.backend as unknown as {
            device?: { limits?: { maxTextureDimension2D?: number } }
            gl?: WebGL2RenderingContext
        }
        const webGpuLimit = backend.device?.limits?.maxTextureDimension2D
        if (webGpuLimit !== undefined) return clampTextureLimit(webGpuLimit)
        if (backend.gl) return clampTextureLimit(Number(backend.gl.getParameter(backend.gl.MAX_TEXTURE_SIZE)))
    } catch {
        // Use the minimum
    }
    return clampTextureLimit(undefined)
}

interface RenderPipelines {
    getForRender: (renderObject: RenderObject, promises?: Promise<unknown>[] | null) => object
    isReady: (renderObject: RenderObject) => boolean
}

interface RenderObject {
    material: object
}

interface PipelineData {
    pipeline?: unknown
    error?: boolean
    programGPU?: WebGLProgram
}

interface PipelineBackend {
    createRenderPipeline: (renderObject: RenderObject, promises: Promise<unknown>[] | null) => void
    get: (pipeline: object) => PipelineData
    gl?: WebGL2RenderingContext
}

interface ErrorScopes {
    pushErrorScope: (filter: 'validation' | 'internal') => void
    popErrorScope: () => Promise<{ message: string } | null>
}

const failures = new WeakMap<WebGPURenderer, WeakSet<object>>()
let unhooked = false

/* compileAsync resolves even on failure, so this reports it. */
export const buildFailed = (renderer: WebGPURenderer, material: object): boolean =>
    failures.get(renderer)?.has(material) ?? false

/* Call the returned close in the same turn as the watched work: it resolves with the first error message, or null (always null on WebGL). */
export const watchGpuErrors = (renderer: WebGPURenderer): (() => Promise<string | null>) => {
    const device = (renderer.backend as unknown as { device?: ErrorScopes }).device
    if (!device) return () => Promise.resolve(null)
    const filters = (['validation', 'internal'] as const).filter((filter) => {
        // An engine without the filter throws a TypeError and pushes nothing.
        try {
            device.pushErrorScope(filter)
            return true
        } catch {
            return false
        }
    })
    return () => Promise.all(filters.map(() => device.popErrorScope().then((error) => error?.message ?? null, () => null)))
        .then((messages) => messages.find((message) => message !== null) ?? null)
}

const pipelineFailed = (backend: PipelineBackend, pipeline: object): boolean => {
    const data = backend.get(pipeline)
    if (data.error === true || data.pipeline === undefined || data.pipeline === null) return true
    const { gl } = backend
    return gl !== undefined && data.programGPU !== undefined && gl.getProgramParameter(data.programGPU, gl.LINK_STATUS) === false
}

/* three r186 caches a pipeline before its async build ends: builds share the wait here, and a render finishes the pipeline. */
export const completePipelines = (renderer: WebGPURenderer): void => {
    const { _pipelines: pipelines, backend } = renderer as unknown as {
        _pipelines?: Partial<RenderPipelines>
        backend: Partial<PipelineBackend>
    }
    if (typeof pipelines?.getForRender !== 'function' || typeof pipelines.isReady !== 'function'
        || typeof backend.createRenderPipeline !== 'function' || typeof backend.get !== 'function') {
        if (!unhooked) console.warn('three.js moved its pipeline internals, so shader builds are not completed or checked.')
        unhooked = true
        return
    }
    const hooked = backend as PipelineBackend
    const getForRender = pipelines.getForRender.bind(pipelines)
    const isReady = pipelines.isReady.bind(pipelines)
    const failedMaterials = new WeakSet<object>()
    const failedPipelines = new WeakSet<object>()
    // A WebGL link status and a settled WebGPU build are final.
    const passed = new WeakSet<object>()
    const building = new WeakMap<object, Promise<void>>()
    const pipelineOf = new WeakMap<RenderObject, object>()
    failures.set(renderer, failedMaterials)

    const failedNow = (renderObject: RenderObject, pipeline: object): boolean => {
        if (failedPipelines.has(pipeline)) return true
        if (passed.has(pipeline) || !isReady(renderObject)) return false
        if (pipelineFailed(hooked, pipeline)) {
            failedPipelines.add(pipeline)
            return true
        }
        if (hooked.gl !== undefined) passed.add(pipeline)
        return false
    }
    const record = (renderObject: RenderObject, pipeline: object): void => {
        if (failedPipelines.has(pipeline)) failedMaterials.add(renderObject.material)
        else failedMaterials.delete(renderObject.material)
    }
    const track = (renderObject: RenderObject, pipeline: object, promises: Promise<unknown>[]): void => {
        const build = promises[promises.length - 1]!.then(() => {
            building.delete(pipeline)
            if (pipelineFailed(hooked, pipeline)) failedPipelines.add(pipeline)
            else passed.add(pipeline)
        })
        building.set(pipeline, build)
        // compileAsync awaits this array after the call, so the verdict is in before it resolves.
        promises[promises.length - 1] = build.then(() => { record(renderObject, pipeline) })
    }
    const compile = (renderObject: RenderObject, pipeline: object, promises: Promise<unknown>[], known: number): void => {
        if (promises.length > known) return track(renderObject, pipeline, promises)
        // three marks the pipeline ready before its WebGPU error scope reports, so a build in flight comes first.
        const build = building.get(pipeline)
        if (build) {
            promises.push(build.then(() => { record(renderObject, pipeline) }))
            return
        }
        // A fresh material gets one more try at a failed WebGPU pipeline; a WebGL link result never changes.
        if (failedPipelines.has(pipeline) && hooked.gl === undefined) {
            failedPipelines.delete(pipeline)
            const data = hooked.get(pipeline)
            data.error = false
            data.pipeline = undefined
            hooked.createRenderPipeline(renderObject, promises)
            if (promises.length > known) return track(renderObject, pipeline, promises)
        }
        failedNow(renderObject, pipeline)
        record(renderObject, pipeline)
    }

    pipelines.getForRender = (renderObject, promises = null) => {
        const known = promises?.length ?? 0
        const pipeline = getForRender(renderObject, promises)
        pipelineOf.set(renderObject, pipeline)
        if (promises !== null) {
            compile(renderObject, pipeline, promises, known)
        } else if (failedNow(renderObject, pipeline)) {
            // Finishing a failed pipeline would hand the draw an invalid one.
            failedMaterials.add(renderObject.material)
        } else if (!isReady(renderObject)) {
            hooked.createRenderPipeline(renderObject, null)
            if (failedNow(renderObject, pipeline)) failedMaterials.add(renderObject.material)
        }
        return pipeline
    }
    pipelines.isReady = (renderObject) => {
        const pipeline = pipelineOf.get(renderObject)
        return isReady(renderObject) && !(pipeline !== undefined && failedPipelines.has(pipeline))
    }
}

type DeviceLostInfo = Parameters<WebGPURenderer['onDeviceLost']>[0]

interface LossWatch {
    lost: Promise<never>
    error: Error | null
    handlers: Set<(info: DeviceLostInfo) => void>
}

const NEVER = new Promise<never>(() => {})
const watches = new WeakMap<WebGPURenderer, LossWatch>()

/* Rejects once the device is lost. Per-batch waits use lossWait. */
export const deviceLoss = (renderer: WebGPURenderer): Promise<never> => watches.get(renderer)?.lost ?? NEVER

export const watchDeviceLoss = (renderer: WebGPURenderer): void => {
    const report = renderer.onDeviceLost
    let reject: (error: Error) => void = () => {}
    const lost = new Promise<never>((_, rejectLoss) => { reject = rejectLoss })
    lost.catch(() => {})
    const watch: LossWatch = { lost, error: null, handlers: new Set() }
    renderer.onDeviceLost = (info) => {
        report.call(renderer, info)
        watch.error ??= new Error(`The graphics device was lost: ${info.message}`)
        reject(watch.error)
        for (const handler of [...watch.handlers]) handler(info)
    }
    watches.set(renderer, watch)
}

/* Assigning onDeviceLost directly stops deviceLoss() from rejecting; this adds a handler beside it. */
export const onDeviceLoss = (renderer: WebGPURenderer, handler: (info: DeviceLostInfo) => void): () => void => {
    if (!watches.has(renderer)) watchDeviceLoss(renderer)
    const { handlers } = watches.get(renderer)!
    handlers.add(handler)
    return () => { handlers.delete(handler) }
}

export const lossWait = (renderer: WebGPURenderer): { lost: Promise<never>, release: () => void } => {
    const watch = watches.get(renderer)
    if (!watch) return { lost: NEVER, release: () => {} }
    if (watch.error) {
        const lost = Promise.reject(watch.error)
        lost.catch(() => {})
        return { lost, release: () => {} }
    }
    let release = (): void => {}
    const lost = new Promise<never>((_, reject) => {
        const handler = (): void => {
            watch.handlers.delete(handler)
            reject(watch.error!)
        }
        watch.handlers.add(handler)
        release = () => { watch.handlers.delete(handler) }
    })
    lost.catch(() => {})
    return { lost, release }
}

export class GpuLostError extends Error {
    constructor() {
        super('The graphics device was lost during the export. Try again once the planet is back on screen.')
        this.name = 'GpuLostError'
    }
}

/* Consumers keep separate scenes and targets, take the queue for every render-plus-readback, and treat an aborted `lost` as a dead generation. */
export interface GpuContext {
    readonly renderer: WebGPURenderer
    readonly backend: GpuBackend
    readonly generation: number
    readonly queue: SerialQueue
    readonly lost: AbortSignal
    readonly textureLimit: number
}

export interface GpuHost {
    current: () => GpuContext
}

export const createGpuContext = (
    renderer: WebGPURenderer,
    backend: GpuBackend,
    generation: number,
): { context: GpuContext, markLost: () => void } => {
    const lost = new AbortController()
    return {
        context: {
            renderer,
            backend,
            generation,
            queue: createSerialQueue(),
            lost: lost.signal,
            textureLimit: readTextureLimit(renderer),
        },
        // Aborts `lost`, which rejects in-flight exports with GpuLostError
        markLost: () => { lost.abort(new GpuLostError()) },
    }
}

/* Firefox before 155 hangs its GPU process when a WebGPU canvas reconfigures on resize (Bugzilla 2045240, 2060449). ?backend= overrides. */
export const FIREFOX_WEBGPU_FLOOR = 155

export interface BackendRoute {
    backend: GpuBackend
    reason: string
}

export const routeBackend = (search: string, userAgent: string): BackendRoute => {
    const requested = new URLSearchParams(search).get('backend')
    if (requested === 'webgl') return { backend: 'webgl', reason: '?backend=webgl requested' }
    if (requested === 'webgpu') return { backend: 'webgpu', reason: '?backend=webgpu requested' }
    const firefox = /Firefox\/(\d+)/.exec(userAgent)
    if (firefox && Number(firefox[1]) < FIREFOX_WEBGPU_FLOOR) {
        return { backend: 'webgl', reason: `Firefox ${firefox[1]} predates the WebGPU resize fix in ${FIREFOX_WEBGPU_FLOOR}` }
    }
    return { backend: 'webgpu', reason: 'WebGPU preferred' }
}
