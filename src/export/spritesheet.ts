import type { ExportRunOutput, ExportRunner } from './contract'
import {
    animatedFrameSize,
    animationPlan,
    createAnimatedSession,
    encodePng,
    encodePngBytes,
    metadataBytes,
    placeOnSheet,
    sequenceMetadata,
    spritesheetMetadata,
    throwIfAborted,
    upscaleFrame,
} from './animated'
import { storeZip, type ArchiveEntry } from './archive'
import { effectiveChromaticAberration } from './effects'
import { exportFilename, exportStem, sequenceFrameFilename } from './filenames'

export const exportSpritesheet: ExportRunner = async (request, options): Promise<ExportRunOutput> => {
    if (request.format !== 'spritesheet') throw new Error(`Spritesheet export received ${request.format}.`)
    const scale = request.recipe.export.scale
    const size = animatedFrameSize(request)
    const chromaticOffset = effectiveChromaticAberration(request.recipe, size)
    const plan = animationPlan(request, size, size)
    const { grid } = plan
    const metadata = spritesheetMetadata(request, plan)
    const withSequence = request.includeSequence === true && request.includeMetadata
    const { session, backdrop } = await createAnimatedSession(request, options)
    try {
        const sheet = new Uint8ClampedArray(grid.width * grid.height * 4)
        const cellPngs: Uint8Array[] = []
        for (let cell = 0; cell < grid.frames.length; cell += 1) {
            throwIfAborted(options.signal)
            const frame = await session.renderFrame(plan.phases[cell]!, { requestId: request.id, signal: options.signal })
            const pixels = upscaleFrame(frame, scale, backdrop, chromaticOffset)
            placeOnSheet(sheet, grid.width, pixels, grid.frames[cell]!)
            if (withSequence) cellPngs.push(await encodePngBytes(pixels, size, size, options.signal))
            options.onProgress?.({ requestId: request.id, stage: 'encode', completed: cell + 1, total: grid.frames.length })
        }
        throwIfAborted(options.signal)
        if (!request.includeMetadata) return {
            files: [{ filename: exportFilename(request.recipe, 'spritesheet', false), mediaType: 'image/png', data: await encodePng(sheet, grid.width, grid.height, options.signal) }],
            warnings: [],
        }
        const stem = exportStem(request.recipe, 'spritesheet')
        const entries: ArchiveEntry[] = [
            { name: `${stem}.png`, data: await encodePngBytes(sheet, grid.width, grid.height, options.signal) },
            { name: `${stem}.json`, data: metadataBytes(metadata) },
        ]
        if (withSequence) {
            plan.order.forEach((cell, index) => { entries.push({ name: sequenceFrameFilename(request.recipe, index), data: cellPngs[cell]! }) })
            const played = plan.order.map((cell) => plan.phases[cell]!)
            entries.push({ name: `${exportStem(request.recipe, 'png-sequence')}.json`, data: metadataBytes(sequenceMetadata(request, size, size, played)) })
        }
        return {
            files: [{ filename: exportFilename(request.recipe, 'spritesheet'), mediaType: 'application/zip', data: storeZip(entries, options.signal) }],
            warnings: [],
        }
    } finally {
        session.dispose()
    }
}
