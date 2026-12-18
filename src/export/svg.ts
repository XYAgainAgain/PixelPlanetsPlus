import type { ExportRunner } from './contract'
import { assertPngAdmission, type PngExportRunOptions } from './png'
import { BAND_ROWS, composeBand, placeRenderedBody, throwIfAborted } from './raster'
import { createExportSession } from './runtime'
import { createBackdropRasterizer } from './backdrop'
import { exportFilename } from './filenames'
import { PLANETS } from '../tsl/values'
import type { SvgWorkerResponse } from './svg.worker'
import { SVG_MAX_BYTES } from './svgPaths'

const megabytes = (bytes: number): string => {
    const value = bytes / (1024 * 1024)
    return value >= 10 ? `${Math.round(value)} MB` : `${value.toFixed(1)} MB`
}

export const svgTooBigMessage = (bytes: number, atLeast: boolean): string =>
    `This picture would make ${atLeast ? 'an SVG of at least' : 'a'} ${megabytes(bytes)}${atLeast ? '' : ' SVG'}, and the limit is ${megabytes(SVG_MAX_BYTES)}. Lower Pixels, turn Dither off, or pick a plainer backdrop.`

const svgEncodingError = (details: string): Error => Object.assign(
    new Error('Something went wrong while saving the export.'),
    { cause: new Error(details), details },
)

export const exportCompositeSvg = async (
    request: Parameters<ExportRunner>[0],
    options: PngExportRunOptions,
): ReturnType<ExportRunner> => {
    if (request.format !== 'svg') throw new Error(`exportCompositeSvg cannot run ${request.format} requests.`)
    throwIfAborted(options.signal)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 0, total: 1 })
    assertPngAdmission(request, options)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 1, total: 1 })
    const { recipe } = request
    const { width, height } = recipe.canvas
    const session = await createExportSession(recipe, options.gpu, { signal: options.signal })
    const listeners = new AbortController()
    let worker: Worker | null = null
    try {
        let settle: ((response: SvgWorkerResponse) => void) | null = null
        let fail: ((reason: unknown) => void) | null = null
        // A worker that fails to load reports before the first call waits, so the failure is kept for it.
        let failure: unknown = null
        const next = (): Promise<SvgWorkerResponse> => new Promise((resolve, reject) => {
            if (failure) reject(failure)
            settle = resolve
            fail = reject
        })
        const stop = (reason: unknown): void => {
            failure ??= reason
            fail?.(reason)
        }
        const abort = (): void => { stop(options.signal?.reason ?? new DOMException('The export was canceled.', 'AbortError')) }
        options.signal?.addEventListener('abort', abort, { signal: listeners.signal })
        const started = new Worker(new URL('./svg.worker.ts', import.meta.url), { type: 'module' })
        worker = started
        started.addEventListener('message', (event: MessageEvent<SvgWorkerResponse>) => { settle?.(event.data) }, { signal: listeners.signal })
        started.addEventListener('messageerror', () => { stop(svgEncodingError('An SVG worker reply could not be read.')) }, { signal: listeners.signal })
        started.addEventListener('error', (event) => { stop(svgEncodingError(event.message)) }, { signal: listeners.signal })
        const call = async (message: unknown, transfer: Transferable[] = []): Promise<SvgWorkerResponse> => {
            throwIfAborted(options.signal)
            const response = next()
            started.postMessage(message, transfer)
            const answer = await response
            if (answer.type === 'error') throw svgEncodingError(answer.message)
            if (answer.type === 'too-big') throw new RangeError(svgTooBigMessage(answer.bytes, answer.atLeast))
            return answer
        }
        const body = await session.renderFrame(recipe.body.phase, {
            requestId: request.id,
            signal: options.signal,
            onProgress: options.onProgress,
        })
        throwIfAborted(options.signal)
        const backdrop = await createBackdropRasterizer(recipe.backdrop, width, height, undefined, options.signal)
        const placement = placeRenderedBody(recipe, body)
        await call({ type: 'start', width, height, maxBytes: SVG_MAX_BYTES })
        for (let startY = 0; startY < height; startY += BAND_ROWS) {
            const rowCount = Math.min(BAND_ROWS, height - startY)
            const rows = composeBand(recipe, body, startY, rowCount, 'composite', backdrop, placement)
            await call({ type: 'band', rows, rowCount }, [rows.buffer])
            options.onProgress?.({ requestId: request.id, stage: 'encode', completed: startY + rowCount, total: height })
        }
        const result = await call({ type: 'finish', title: `${PLANETS[recipe.celestialType].name}, seed ${recipe.seed}` })
        if (result.type !== 'done') throw svgEncodingError(`Unexpected SVG worker reply ${result.type}.`)
        return {
            files: [{ filename: exportFilename(recipe, 'svg'), mediaType: 'image/svg+xml', data: result.blob }],
            warnings: [],
        }
    } finally {
        listeners.abort()
        worker?.terminate()
        session.dispose()
    }
}
