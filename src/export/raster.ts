import { alphaBounds, placeBody, type BodyPlacement } from './layout'
import { applyChromaticAberration, effectiveChromaticAberration } from './effects'
import type { ExportFrame } from './runtime'
import type { RenderProgress, SceneRecipeV2 } from './types'
import type { BackdropRasterizer } from './backdrop'
import type { PngRequest, PngResponse } from './workerProtocol'

export const BAND_ROWS = 128

export const throwIfAborted = (signal?: AbortSignal): void => {
    if (signal?.aborted) throw signal.reason ?? new DOMException('The export was canceled.', 'AbortError')
}

const pngEncodingError = (details: string): Error => Object.assign(
    new Error('Something went wrong while saving the export.'),
    { cause: new Error(details), details },
)

/* Source-over on premultiplied, display-encoded 8-bit values, as the browser stacks canvases; no linearizing, so soft edges match the screen. */
export const blendOver = (
    target: Uint8ClampedArray,
    targetOffset: number,
    source: ArrayLike<number>,
    sourceOffset: number,
): void => {
    const sourceAlpha = source[sourceOffset + 3]! / 255
    if (sourceAlpha === 0) return
    if (sourceAlpha === 1) {
        for (let channel = 0; channel < 4; channel += 1) target[targetOffset + channel] = source[sourceOffset + channel]!
        return
    }
    const targetAlpha = target[targetOffset + 3]! / 255
    const keep = targetAlpha * (1 - sourceAlpha)
    const alpha = sourceAlpha + keep
    for (let channel = 0; channel < 3; channel += 1) {
        const premultiplied = source[sourceOffset + channel]! * sourceAlpha + target[targetOffset + channel]! * keep
        target[targetOffset + channel] = Math.round(premultiplied / alpha)
    }
    target[targetOffset + 3] = Math.round(alpha * 255)
}

// Placed by the full body's art box, so isolated layer passes stay registered to the composite.
export const placeRenderedBody = (recipe: SceneRecipeV2, body: ExportFrame): BodyPlacement => placeBody(
    recipe.body.center, recipe.canvas.width, recipe.canvas.height, body.width, recipe.export.scale,
    alphaBounds(body.pixels, body.width, body.height),
)

export const composeBand = (
    recipe: SceneRecipeV2,
    body: ExportFrame | null,
    startY: number,
    rowCount: number,
    mode: 'composite' | 'body' | 'background' | 'mask',
    backdropRasterizer: BackdropRasterizer | null,
    placement: BodyPlacement | null = body && placeRenderedBody(recipe, body),
): Uint8ClampedArray => {
    const { width } = recipe.canvas
    const output = mode === 'body' || mode === 'mask'
        ? new Uint8ClampedArray(width * rowCount * 4)
        : backdropRasterizer?.renderBand(startY, rowCount)
            ?? new Uint8ClampedArray(width * rowCount * 4)
    if (mode === 'background' || !body || !placement) return output
    paintBodyBand(output, width, body, startY, rowCount, placement, mode === 'mask')
    // Only the flattened composite carries the effect; passes stay clean for recombination and masks.
    if (mode === 'composite') applyChromaticAberration(output, width, rowCount, effectiveChromaticAberration(recipe, width))
    return output
}

export const paintBodyBand = (
    output: Uint8ClampedArray,
    width: number,
    body: ExportFrame,
    startY: number,
    rowCount: number,
    placement: BodyPlacement,
    mask = false,
    sourceTop = 0,
    sourceHeight = body.height,
): void => {
    const { left, top, size } = placement
    for (let localY = 0; localY < rowCount; localY += 1) {
        const canvasY = startY + localY
        const sourceY = Math.floor((canvasY - top) * sourceHeight / size) - sourceTop
        if (sourceY < 0 || sourceY >= body.height) continue
        for (let canvasX = Math.max(0, left); canvasX < Math.min(width, left + size); canvasX += 1) {
            const sourceX = Math.floor((canvasX - left) * body.width / size)
            const sourceOffset = (sourceY * body.width + sourceX) * 4
            const targetOffset = (localY * width + canvasX) * 4
            if (body.pixels[sourceOffset + 3] === 0) continue
            if (mask) {
                output[targetOffset] = 255
                output[targetOffset + 1] = 255
                output[targetOffset + 2] = 255
                output[targetOffset + 3] = body.pixels[sourceOffset + 3]!
                continue
            }
            blendOver(output, targetOffset, body.pixels, sourceOffset)
        }
    }
}

interface EncodeOptions {
    requestId: string
    width: number
    height: number
    signal?: AbortSignal
    onProgress?: (progress: RenderProgress) => void
    band: (startY: number, rowCount: number, signal?: AbortSignal) => Uint8ClampedArray | Promise<Uint8ClampedArray>
    maxBytes?: number
    // Reused across images and terminated by the caller; without one, each image starts and stops a worker.
    worker?: Worker
}

export const createPngWorker = (): Worker => new Worker(new URL('./png.worker.ts', import.meta.url), { type: 'module' })

export const encodePngBands = async (options: EncodeOptions): Promise<Blob> => {
    throwIfAborted(options.signal)
    const worker = options.worker ?? createPngWorker()
    const listeners = new AbortController()
    const bandController = new AbortController()
    const chunks: BlobPart[] = []
    let chunkBytes = 0
    let completed = 0
    let resolveEvent: (() => void) | null = null
    let rejectEvent: ((reason: unknown) => void) | null = null
    let done = false
    let pendingError: unknown = null
    const wait = (): Promise<void> => new Promise((resolve, reject) => {
        if (pendingError) {
            const error = pendingError
            pendingError = null
            reject(error)
            return
        }
        resolveEvent = resolve
        rejectEvent = reject
    })
    const settleResolve = (): void => {
        const resolve = resolveEvent
        resolveEvent = null
        rejectEvent = null
        resolve?.()
    }
    const settleReject = (error: unknown): void => {
        const reject = rejectEvent
        resolveEvent = null
        rejectEvent = null
        if (reject) reject(error)
        else pendingError = error
    }
    const post = (message: PngRequest, transfer: Transferable[] = []): void => { worker.postMessage(message, transfer) }
    const abort = (): void => {
        post({ type: 'cancel' })
        settleReject(options.signal?.reason ?? new DOMException('The export was canceled.', 'AbortError'))
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    worker.addEventListener('message', (event: MessageEvent<PngResponse>) => {
        const response = event.data
        if (response.type === 'chunk') {
            if (pendingError) return
            chunkBytes += response.chunk.byteLength
            if (options.maxBytes !== undefined && chunkBytes > options.maxBytes) {
                const error = new RangeError('This PNG exceeds the available file memory. Try a smaller canvas or lower scale.')
                bandController.abort(error)
                settleReject(error)
                pendingError = error
                post({ type: 'cancel' })
            } else chunks.push(response.chunk)
        }
        else if (response.type === 'error') settleReject(pngEncodingError(response.message))
        else if (response.type === 'done') {
            done = true
            settleResolve()
        } else settleResolve()
    }, { signal: listeners.signal })
    worker.addEventListener('messageerror', () => { settleReject(pngEncodingError('A PNG worker reply could not be read.')) }, { signal: listeners.signal })
    worker.addEventListener('error', (event) => {
        const details = event.error instanceof Error ? `${event.error.name}: ${event.error.message}` : event.message
        settleReject(pngEncodingError(details))
    }, { signal: listeners.signal })
    try {
        post({ type: 'start', width: options.width, height: options.height })
        await wait()
        for (let startY = 0; startY < options.height; startY += BAND_ROWS) {
            throwIfAborted(options.signal)
            const rowCount = Math.min(BAND_ROWS, options.height - startY)
            const rows = await options.band(startY, rowCount, bandController.signal)
            throwIfAborted(options.signal)
            if (pendingError) throw pendingError
            post({ type: 'band', rows, rowCount }, [rows.buffer])
            await wait()
            completed += rowCount
            options.onProgress?.({ requestId: options.requestId, stage: 'encode', completed, total: options.height })
        }
        throwIfAborted(options.signal)
        post({ type: 'finish' })
        while (!done) await wait()
        throwIfAborted(options.signal)
        return new Blob(chunks, { type: 'image/png' })
    } finally {
        options.signal?.removeEventListener('abort', abort)
        listeners.abort()
        if (!options.worker) worker.terminate()
    }
}
