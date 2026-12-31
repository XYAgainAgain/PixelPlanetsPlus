import type { ExportRunOutput, ExportRunner } from './contract'
import {
    animatedFrameSize,
    createAnimatedSession,
    encodePngBytes,
    metadataBytes,
    playbackPhases,
    sequenceMetadata,
    throwIfAborted,
    upscaleFrame,
} from './animated'
import { storeZip, type ArchiveEntry } from './archive'
import { effectiveChromaticAberration } from './effects'
import { exportFilename, exportStem, sequenceFrameFilename } from './filenames'
import { createPngWorker } from './raster'
import { loadWorld } from './runtime'

export const exportPngSequence: ExportRunner = async (request, options): Promise<ExportRunOutput> => {
    if (request.format !== 'png-sequence') throw new Error(`PNG sequence export received ${request.format}.`)
    await loadWorld(request.recipe, options.signal)
    const phases = playbackPhases(request)
    const scale = request.recipe.export.scale
    const size = animatedFrameSize(request)
    const chromaticOffset = effectiveChromaticAberration(request.recipe, size)
    const metadata = sequenceMetadata(request, size, size, phases)
    const { session, backdrop } = await createAnimatedSession(request, options)
    const entries: ArchiveEntry[] = []
    const stem = exportStem(request.recipe, 'png-sequence')
    let worker = null as Worker | null
    // A terminated worker never replies, so teardown has to abort the encode still waiting on it.
    const teardown = new AbortController()
    const encodeSignal = options.signal ? AbortSignal.any([options.signal, teardown.signal]) : teardown.signal
    const encodeFrame = async (index: number, pixels: Uint8ClampedArray): Promise<void> => {
        // Made in the same turn as the encoder's listeners, so a worker load failure reaches them.
        worker ??= createPngWorker()
        entries[index] = { name: sequenceFrameFilename(request.recipe, index), data: await encodePngBytes(pixels, size, size, encodeSignal, worker) }
        options.onProgress?.({ requestId: request.id, stage: 'encode', completed: index + 1, total: phases.length })
    }
    try {
        let encoding = Promise.resolve()
        for (let index = 0; index < phases.length; index += 1) {
            throwIfAborted(options.signal)
            const frame = await session.renderFrame(phases[index]!, { requestId: request.id, signal: options.signal })
            await encoding
            encoding = encodeFrame(index, upscaleFrame(frame, scale, backdrop, chromaticOffset))
            // Stops an unhandled rejection when a render fails first
            encoding.catch(() => {})
        }
        await encoding
        throwIfAborted(options.signal)
        entries.push({ name: `${stem}.json`, data: metadataBytes(metadata) })
        return {
            files: [{ filename: exportFilename(request.recipe, 'png-sequence'), mediaType: 'application/zip', data: storeZip(entries, options.signal) }],
            warnings: [],
        }
    } finally {
        teardown.abort()
        worker?.terminate()
        session.dispose()
    }
}
