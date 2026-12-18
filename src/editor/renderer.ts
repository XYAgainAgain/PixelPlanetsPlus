import { WebGPURenderer } from 'three/webgpu'
import { routeBackend, watchDeviceLoss, type GpuBackend } from '../gpu'

export const backendOf = (candidate: WebGPURenderer): GpuBackend => {
    const backend = candidate.backend as unknown as { isWebGPUBackend?: boolean }
    return backend.isWebGPUBackend ? 'webgpu' : 'webgl'
}

const INIT_LIMIT_MS = 4000
const WATCH_TICK_MS = 250

const initializeWithin = async (candidate: WebGPURenderer, name: string): Promise<WebGPURenderer> => {
    watchDeviceLoss(candidate)
    const init = candidate.init()
    let watchdog = 0
    try {
        await Promise.race([
            init,
            new Promise<never>((_, reject) => {
                let waited = 0
                // A hidden tab can stall the start, so only time on screen counts.
                watchdog = window.setInterval(() => {
                    if (!document.hidden) waited += WATCH_TICK_MS
                    if (waited >= INIT_LIMIT_MS) reject(new Error(`${name} initialization timed out after ${INIT_LIMIT_MS / 1000} seconds`))
                }, WATCH_TICK_MS)
            }),
        ])
        return candidate
    } catch (error: unknown) {
        // three's dispose frees nothing before init ends, so a late init would keep its device and frame loop alive.
        void init.then(() => candidate.dispose(), () => {}).catch(() => {})
        throw error
    } finally {
        window.clearInterval(watchdog)
    }
}

// Each renderer needs a new canvas: one that has had a context never yields another kind.
export const initializeForcedWebGL = async (): Promise<WebGPURenderer> => {
    const fallback = await initializeWithin(new WebGPURenderer({ antialias: false, alpha: true, forceWebGL: true }), 'Forced WebGL')
    console.info(`Renderer backend: ${backendOf(fallback)} (forced fallback)`)
    return fallback
}

export const initializeRenderer = async (): Promise<{ renderer: WebGPURenderer, forced: boolean }> => {
    const route = routeBackend(location.search, navigator.userAgent)
    if (route.backend === 'webgl') {
        console.info(`${route.reason}; using WebGL.`)
        return { renderer: await initializeForcedWebGL(), forced: true }
    }
    try {
        const primary = await initializeWithin(new WebGPURenderer({ antialias: false, alpha: true }), 'WebGPU')
        console.info(`Renderer backend: ${backendOf(primary)} (${route.reason})`)
        return { renderer: primary, forced: false }
    } catch (error: unknown) {
        console.info('WebGPU initialization failed or stalled; trying forced WebGL.', error)
    }
    return { renderer: await initializeForcedWebGL(), forced: true }
}
