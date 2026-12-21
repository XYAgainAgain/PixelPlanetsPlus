import { createBackdropRasterizer } from './backdrop'
import type { ExportRunOptions } from './contract'
import { applyChromaticAberration, effectiveChromaticAberration } from './effects'
import { placeBody } from './layout'
import type { PreflightEstimate } from './preflight'
import { composeBand, paintBodyBand, placeRenderedBody, throwIfAborted } from './raster'
import { createExportSession, type ExportFrame, type ExportSession } from './runtime'
import { stitchTileRow, tiledAlphaBounds, tileStep, type TileRenderer } from './tiles'
import type { RenderRequest } from './types'

const renderTile = (session: ExportSession, phase: number, requestId: string, signal?: AbortSignal): TileRenderer =>
    ({ x, y, apron }) => session.renderFrame(phase, { requestId, signal, tile: { x: x - apron, y: y - apron } })

export const scanStillArt = async (recipe: RenderRequest['recipe'], options: ExportRunOptions, tileSide: number) => {
    const session = await createExportSession(recipe, options.gpu, { signal: options.signal, tileSide })
    try {
        return await tiledAlphaBounds(session.width, tileSide, renderTile(session, recipe.body.phase, 'fit-canvas', options.signal))
    } finally {
        session.dispose()
    }
}

export const prepareStill = async (request: RenderRequest, options: ExportRunOptions, estimate: PreflightEstimate) => {
    const { id: requestId, recipe } = request
    const { signal, onProgress } = options
    const { width, height } = recipe.canvas
    const { tileSide, streamedStill } = estimate
    const session = await createExportSession(recipe, options.gpu, { signal, tileSide })
    try {
        const phase = recipe.body.phase
        if (!tileSide) {
            const body = await session.renderFrame(phase, { requestId, signal, onProgress })
            throwIfAborted(signal)
            const backdrop = await createBackdropRasterizer(recipe.backdrop, width, height, undefined, signal, streamedStill)
            const placement = placeRenderedBody(recipe, body)
            return {
                band: (startY: number, rows: number) => composeBand(recipe, body, startY, rows, 'composite', backdrop, placement),
                dispose: session.dispose,
            }
        }

        const side = session.width
        const step = tileStep(tileSide)
        const render = renderTile(session, phase, requestId, signal)
        const total = Math.ceil(side / step) ** 2
        let completed = 0
        onProgress?.({ requestId, stage: 'render', completed, total })
        const art = await tiledAlphaBounds(side, tileSide, render, () => {
            completed += 1
            onProgress?.({ requestId, stage: 'render', completed, total })
        })
        throwIfAborted(signal)
        const placement = placeBody(recipe.body.center, width, height, side, recipe.export.scale, art)
        const backdrop = await createBackdropRasterizer(recipe.backdrop, width, height, undefined, signal, true)
        const shift = effectiveChromaticAberration(recipe, width)
        let row: ExportFrame | undefined
        let sourceTop = -1

        const scale = recipe.export.scale
        const left = Math.max(placement.art.x, Math.floor(-placement.left / scale))
        const right = Math.min(placement.art.x + placement.art.width, Math.ceil((width - placement.left) / scale))
        const band = async (startY: number, rows: number, encodeSignal?: AbortSignal): Promise<Uint8ClampedArray> => {
            const activeSignal = encodeSignal && signal ? AbortSignal.any([encodeSignal, signal]) : encodeSignal ?? signal
            throwIfAborted(activeSignal)
            const output = backdrop.renderBand(startY, rows)
            const first = Math.max(placement.art.y, Math.floor((startY - placement.top) / scale))
            const last = Math.min(placement.art.y + placement.art.height - 1, Math.floor((startY + rows - 1 - placement.top) / scale))
            for (let top = Math.floor(first / step) * step; art && left < right && first <= last && top <= last; top += step) {
                if (top !== sourceTop) {
                    row = undefined
                    row = await stitchTileRow(side, tileSide, top, renderTile(session, phase, requestId, activeSignal), left, right)
                    sourceTop = top
                }
                paintBodyBand(output, width, row!, startY, rows, placement, false, top, side)
            }
            // Whole output rows already include both sides of every horizontal tile seam.
            applyChromaticAberration(output, width, rows, shift)
            return output
        }
        return { band, dispose: session.dispose }
    } catch (error) {
        session.dispose()
        throw error
    }
}
