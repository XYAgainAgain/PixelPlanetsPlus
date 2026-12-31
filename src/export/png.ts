import type { ExportRunOptions, ExportRunner } from './contract'
import { preflightRenderRequest, type PreflightLimits } from './preflight'
import { encodePngBands, throwIfAborted } from './raster'
import { loadWorld } from './runtime'
import { prepareStill } from './still'
import { exportFilename } from './filenames'

export interface PngExportRunOptions extends ExportRunOptions {
    preflightLimits?: PreflightLimits
}

const runtimeLimits = (options: ExportRunOptions): PreflightLimits => {
    const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    return {
        maxTextureDimension2D: options.gpu.current().textureLimit,
        maxWorkingBytes: deviceMemory ? deviceMemory * 1024 ** 3 * 0.25 : 512 * 1024 ** 2,
        maxBlobBytes: 512 * 1024 ** 2,
    }
}

export const assertPngAdmission = async (request: Parameters<ExportRunner>[0], options: PngExportRunOptions) => {
    await loadWorld(request.recipe, options.signal)
    const limits = options.preflightLimits ?? runtimeLimits(options)
    const maxTextureDimension2D = Math.min(limits.maxTextureDimension2D, options.gpu.current().textureLimit)
    const result = preflightRenderRequest(request, { ...limits, maxTextureDimension2D })
    if (!result.admitted) throw new RangeError(result.reasons[0])
    return result.estimate
}

export const exportCompositePng = async (
    request: Parameters<ExportRunner>[0],
    options: PngExportRunOptions,
): ReturnType<ExportRunner> => {
    if (request.format !== 'png') throw new Error(`exportCompositePng cannot run ${request.format} requests.`)
    throwIfAborted(options.signal)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 0, total: 1 })
    const estimate = await assertPngAdmission(request, options)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 1, total: 1 })
    const still = await prepareStill(request, options, estimate)
    try {
        const data = await encodePngBands({
            requestId: request.id,
            width: request.recipe.canvas.width,
            height: request.recipe.canvas.height,
            signal: options.signal,
            onProgress: options.onProgress,
            band: still.band,
            maxBytes: estimate.streamedStill ? estimate.blobBytes : undefined,
        })
        return {
            files: [{ filename: exportFilename(request.recipe, 'png'), mediaType: 'image/png', data }],
            warnings: [],
        }
    } finally {
        still.dispose()
    }
}
