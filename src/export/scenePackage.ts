import { strToU8 } from 'fflate'
import { storeZip, type ArchiveEntry } from './archive'
import { SCENE_PACKAGE_BASE_PASSES, type ExportRunner } from './contract'
import { exportFilename } from './filenames'
import { assertPngAdmission } from './png'
import { composeBand, encodePngBands, placeRenderedBody, throwIfAborted } from './raster'
import type { BodyPlacement } from './layout'
import { effectiveChromaticAberration } from './effects'
import { createExportSession, type ExportFrame } from './runtime'
import { createBackdropRasterizer, type BackdropRasterizer } from './backdrop'

const safeName = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const encodePass = async (
    request: Parameters<ExportRunner>[0],
    frame: ExportFrame | null,
    mode: 'composite' | 'body' | 'background' | 'mask',
    options: Parameters<ExportRunner>[1],
    backdrop: BackdropRasterizer | null,
    placement: BodyPlacement | null,
): Promise<Uint8Array> => new Uint8Array(await (await encodePngBands({
    requestId: request.id,
    width: request.recipe.canvas.width,
    height: request.recipe.canvas.height,
    signal: options.signal,
    onProgress: options.onProgress,
    band: (startY, rowCount) => composeBand(request.recipe, frame, startY, rowCount, mode, backdrop, placement),
})).arrayBuffer())

export const exportScenePackage: ExportRunner = async (request, options) => {
    if (request.format !== 'scene-package') throw new Error(`exportScenePackage cannot run ${request.format} requests.`)
    throwIfAborted(options.signal)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 0, total: 1 })
    assertPngAdmission(request, options)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 1, total: 1 })
    const session = await createExportSession(request.recipe, options.gpu, { signal: options.signal })
    try {
        const frameOptions = { requestId: request.id, signal: options.signal, onProgress: options.onProgress }
        const body = await session.renderFrame(request.recipe.body.phase, frameOptions)
        throwIfAborted(options.signal)
        const backdrop = await createBackdropRasterizer(
            request.recipe.backdrop,
            request.recipe.canvas.width,
            request.recipe.canvas.height,
            undefined,
            options.signal,
        )
        const placement = placeRenderedBody(request.recipe, body)
        const entries: ArchiveEntry[] = []
        for (const pass of SCENE_PACKAGE_BASE_PASSES) {
            const usesBackdrop = pass.mode === 'composite' || pass.mode === 'background'
            entries.push({
                name: pass.name,
                data: await encodePass(request, pass.mode === 'background' ? null : body, pass.mode, options, usesBackdrop ? backdrop : null, placement),
            })
        }
        // Recombining the passes reproduces the composite only before its post effects, so say which ran.
        const chromaticAberration = effectiveChromaticAberration(request.recipe, request.recipe.canvas.width)
        const scene = chromaticAberration > 0
            ? { ...request.recipe, postEffects: { chromaticAberration: { offsetPixels: chromaticAberration, appliedTo: ['composite.png'] } } }
            : request.recipe
        entries.push({ name: 'scene.json', data: strToU8(JSON.stringify(scene, null, 2)) })
        if (request.includeLayers) {
            for (const layerId of session.visibleLayerIds()) {
                throwIfAborted(options.signal)
                session.setIsolatedLayer(layerId)
                const layer = await session.renderFrame(request.recipe.body.phase, frameOptions)
                entries.push({ name: `layers/${safeName(layerId)}.png`, data: await encodePass(request, layer, 'body', options, null, placement) })
            }
            session.setIsolatedLayer(null)
        }
        throwIfAborted(options.signal)
        const data = storeZip(entries, options.signal, (completed, total) => {
            options.onProgress?.({ requestId: request.id, stage: 'package', completed, total })
        })
        return {
            files: [{ filename: exportFilename(request.recipe, 'scene-package'), mediaType: 'application/zip', data }],
            warnings: [],
        }
    } finally {
        session.dispose()
    }
}
