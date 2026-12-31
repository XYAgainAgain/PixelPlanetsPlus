import type { ExportRunOutput, ExportRunner } from './contract'
import { animatedFrameSize, createAnimatedSession, playbackPhases, throwIfAborted, upscaleFrame, type AnimatedExportRunOptions } from './animated'
import { effectiveChromaticAberration } from './effects'
import { exportFilename } from './filenames'
import { gifKeptFrameBytes } from './preflight'
import { loadWorld, type ExportFrame } from './runtime'
import { distributeGifDelays } from './timing'
import type { GifRequest, GifResponse } from './workerProtocol'

const gifEncodingError = (details: string): Error => Object.assign(
    new Error('Something went wrong while saving the GIF.'),
    { cause: new Error(details), details },
)

type Reply<T extends GifResponse['type']> = Extract<GifResponse, { type: T }>

/* Cancel ends the wait; the caller ends the worker. */
const ask = <T extends GifResponse['type']>(
    worker: Worker,
    message: GifRequest,
    expected: T,
    signal?: AbortSignal,
    transfer: Transferable[] = [],
): Promise<Reply<T>> => new Promise((resolve, reject) => {
    throwIfAborted(signal)
    const listeners = new AbortController()
    const settle = (outcome: () => void): void => {
        listeners.abort()
        outcome()
    }
    worker.addEventListener('message', (event: MessageEvent<GifResponse>) => {
        const response = event.data
        settle(() => {
            if (response.type === 'error') reject(gifEncodingError(response.message))
            else if (response.type !== expected) reject(gifEncodingError(`Expected ${expected} from the GIF worker, received ${response.type}.`))
            else resolve(response as Reply<T>)
        })
    }, { signal: listeners.signal })
    worker.addEventListener('messageerror', () => {
        settle(() => { reject(gifEncodingError('A GIF worker reply could not be read.')) })
    }, { signal: listeners.signal })
    worker.addEventListener('error', (event) => {
        settle(() => { reject(gifEncodingError(event.error instanceof Error ? `${event.error.name}: ${event.error.message}` : event.message)) })
    }, { signal: listeners.signal })
    signal?.addEventListener('abort', () => {
        settle(() => { reject(signal.reason ?? new DOMException('The export was canceled.', 'AbortError')) })
    }, { signal: listeners.signal })
    worker.postMessage(message, transfer)
})

export const exportGif: ExportRunner = async (request, options): Promise<ExportRunOutput> => {
    if (request.format !== 'gif') throw new Error(`GIF export received ${request.format}.`)
    await loadWorld(request.recipe, options.signal)
    // Runs before the session and worker exist, so a rejection leaks nothing.
    const phases = playbackPhases(request)
    const delays = distributeGifDelays(request.recipe.export.framesPerSecond, phases.length)
    const scale = request.recipe.export.scale
    const size = animatedFrameSize(request)
    const chromaticOffset = effectiveChromaticAberration(request.recipe, size)
    const { session, backdrop } = await createAnimatedSession(request, options)
    let worker: Worker | null = null
    const keepFrames = gifKeptFrameBytes(session.width, phases.length) > 0
    const kept: ExportFrame[] = []

    try {
        worker = new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' })
        await ask(worker, {
            type: 'gif-start', width: size, height: size,
            transparent: request.recipe.backdrop.base.kind === 'transparent'
                && (options as AnimatedExportRunOptions).oneBitTransparency !== false,
        }, 'ready', options.signal)
        for (let index = 0; index < phases.length; index += 1) {
            throwIfAborted(options.signal)
            const frame = await session.renderFrame(phases[index]!, { requestId: request.id, signal: options.signal })
            if (keepFrames) kept.push(frame)
            const rgba = upscaleFrame(frame, scale, backdrop, chromaticOffset)
            await ask(worker, { type: 'gif-sample', rgba }, 'ready', options.signal, [rgba.buffer])
            options.onProgress?.({ requestId: request.id, stage: 'palette', completed: index + 1, total: phases.length })
        }
        throwIfAborted(options.signal)
        await ask(worker, { type: 'gif-palette' }, 'palette-ready', options.signal)
        for (let index = 0; index < phases.length; index += 1) {
            throwIfAborted(options.signal)
            const frame = kept[index] ?? await session.renderFrame(phases[index]!, { requestId: request.id, signal: options.signal })
            const rgba = upscaleFrame(frame, scale, backdrop, chromaticOffset)
            await ask(worker, { type: 'gif-frame', rgba, delay: delays[index]! }, 'frame-ready', options.signal, [rgba.buffer])
            options.onProgress?.({ requestId: request.id, stage: 'encode', completed: index + 1, total: phases.length })
        }
        throwIfAborted(options.signal)
        const { bytes } = await ask(worker, { type: 'gif-finish' }, 'done', options.signal)
        return {
            files: [{ filename: exportFilename(request.recipe, 'gif'), mediaType: 'image/gif', data: new Blob([bytes], { type: 'image/gif' }) }],
            warnings: [],
        }
    } finally {
        worker?.terminate()
        session.dispose()
    }
}
