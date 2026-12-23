import { strToU8 } from 'fflate'
import { bodyFrameSize, createSpritesheetGrid, type SpritesheetGrid } from './layout'
import { preflightRenderRequest, type PreflightLimits } from './preflight'
import { createExportSession, type ExportFrame } from './runtime'
import { animatedFrameCounts, animationTiming, generatePhaseSamples, playedLoops } from './timing'
import { createBackdropRasterizer } from './backdrop'
import type { ExportRunOptions } from './contract'
import { applyChromaticAberration, effectiveChromaticAberration } from './effects'
import { SEQUENCE_FRAME_DIGITS, sequenceFramePrefix } from './filenames'
import { blendOver, encodePngBands } from './raster'
import type { BackdropSummaryV2, PhaseRangeV2, PostEffectsSummary, RenderRequest, SequenceMetadataV2, SpritesheetMetadataV2 } from './types'

const DEFAULT_WORKING_LIMIT = 512 * 1024 * 1024
const DEFAULT_BLOB_LIMIT = 512 * 1024 * 1024

export interface AnimatedExportRunOptions extends ExportRunOptions {
    preflightLimits?: PreflightLimits
    oneBitTransparency?: boolean
}

export const throwIfAborted = (signal?: AbortSignal): void => {
    if (signal?.aborted) throw signal.reason ?? new DOMException('The export was canceled.', 'AbortError')
}

const runtimeLimits = (options: ExportRunOptions): PreflightLimits => {
    const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    return {
        maxTextureDimension2D: options.gpu.current().textureLimit,
        maxWorkingBytes: deviceMemory ? deviceMemory * 1024 ** 3 * 0.25 : DEFAULT_WORKING_LIMIT,
        maxBlobBytes: DEFAULT_BLOB_LIMIT,
    }
}

export const preflightAnimatedExport = (request: RenderRequest, options: AnimatedExportRunOptions): void => {
    const result = preflightRenderRequest(request, options.preflightLimits ?? runtimeLimits(options))
    if (!result.admitted) throw Object.assign(new RangeError(result.reasons[0]), { details: result.details })
}

// Forward follows the planet's turn: a rising phase turns it clockwise, so a counterclockwise recipe runs end to start
export const playbackPhases = ({ recipe }: Pick<RenderRequest, 'recipe'>): number[] => {
    const { startPhase, endPhase, frameCount, direction, counterclockwise } = recipe.export
    const [from, to] = counterclockwise ? [endPhase, startPhase] : [startPhase, endPhase]
    const loop = generatePhaseSamples(from, to, frameCount, direction)
    const way = (direction === 'reverse') === (to > from) ? -1 : 1
    return Array.from({ length: playedLoops(recipe) }, (_, turn) => loop.map((phase) => phase + way * turn)).flat()
}

export interface AnimationPlan {
    phases: readonly number[]
    order: readonly number[]
    grid: SpritesheetGrid
}

// Ping-Pong renders each outbound cell once, then plays the interior cells back: 0 1 2 3 2 1.
export const animationPlan = (request: RenderRequest, cellWidth: number, cellHeight: number): AnimationPlan => {
    const { export: settings } = request.recipe
    const played = playbackPhases(request)
    const { cells } = animatedFrameCounts(played.length, settings.direction)
    const outbound = Array.from({ length: cells }, (_, index) => index)
    return {
        phases: played.slice(0, cells),
        order: settings.direction === 'ping-pong' ? [...outbound, ...outbound.slice(1, -1).reverse()] : outbound,
        grid: createSpritesheetGrid(cells, settings.columns, cellWidth, cellHeight, settings.margin),
    }
}

export const encodePng = (pixels: Uint8ClampedArray, width: number, height: number, signal?: AbortSignal, worker?: Worker): Promise<Blob> => encodePngBands({
    requestId: '', width, height, signal, worker,
    band: (startY, rowCount) => pixels.slice(startY * width * 4, (startY + rowCount) * width * 4),
})

export const encodePngBytes = async (pixels: Uint8ClampedArray, width: number, height: number, signal?: AbortSignal, worker?: Worker): Promise<Uint8Array> =>
    new Uint8Array(await (await encodePng(pixels, width, height, signal, worker)).arrayBuffer())

export const animatedFrameSize = (request: RenderRequest): number =>
    bodyFrameSize(request.recipe.celestialType, request.recipe.pixels, request.recipe.export.scale, request.recipe.knobs)

export const hasFrozenBackdrop = (request: RenderRequest): boolean =>
    request.recipe.backdrop.base.kind !== 'transparent' || request.recipe.backdrop.stars !== null

const frozenBackdrop = async (request: RenderRequest, size: number, signal?: AbortSignal): Promise<Uint8ClampedArray | null> => hasFrozenBackdrop(request)
    ? (await createBackdropRasterizer(request.recipe.backdrop, size, size, undefined, signal)).renderBand(0, size)
    : null

/* Returns a fresh buffer, safe to transfer to a worker. chromaticOffset also covers the backdrop, like the PNG composite. */
export const upscaleFrame = (
    frame: ExportFrame,
    scale: number,
    backdrop: Uint8ClampedArray | null,
    chromaticOffset = 0,
): Uint8ClampedArray<ArrayBuffer> => {
    const width = frame.width * scale
    const height = frame.height * scale
    if (scale === 1 && !backdrop) {
        const copy = frame.pixels.slice()
        applyChromaticAberration(copy, width, height, chromaticOffset)
        return copy
    }
    const output = backdrop ? backdrop.slice() : new Uint8ClampedArray(width * height * 4)
    const texels = new Uint32Array(frame.pixels.buffer, frame.pixels.byteOffset, frame.width * frame.height)
    const outputTexels = new Uint32Array(output.buffer)
    for (let y = 0; y < height; y += 1) {
        const repeat = y % scale
        if (repeat > 0 && !backdrop) {
            outputTexels.copyWithin(y * width, (y - repeat) * width, (y - repeat + 1) * width)
            continue
        }
        const sourceRow = (y - repeat) / scale * frame.width
        let target = y * width
        for (let x = 0; x < frame.width; x += 1) {
            const source = sourceRow + x
            const texel = texels[source]!
            const alpha = frame.pixels[source * 4 + 3]!
            for (const end = target + scale; target < end; target += 1) {
                if (alpha === 255) outputTexels[target] = texel
                else if (alpha > 0) blendOver(output, target * 4, frame.pixels, source * 4)
            }
        }
    }
    applyChromaticAberration(output, width, height, chromaticOffset)
    return output
}

export const createAnimatedSession = async (request: RenderRequest, options: AnimatedExportRunOptions) => {
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 0, total: 1 })
    preflightAnimatedExport(request, options)
    options.onProgress?.({ requestId: request.id, stage: 'preflight', completed: 1, total: 1 })
    throwIfAborted(options.signal)
    const session = await createExportSession(request.recipe, options.gpu, {
        signal: options.signal, timing: animationTiming(request.recipe.export, request.format === 'gif'),
    })
    try {
        const backdrop = await frozenBackdrop(request, animatedFrameSize(request), options.signal)
        return { session, backdrop }
    } catch (error) {
        session.dispose()
        throw error
    }
}

const isTransparent = (request: RenderRequest): boolean =>
    request.recipe.backdrop.base.kind === 'transparent'

const postEffects = (request: RenderRequest, width: number): { postEffects?: PostEffectsSummary } => {
    const offsetPixels = effectiveChromaticAberration(request.recipe, width)
    return offsetPixels > 0 ? { postEffects: { chromaticAberration: { offsetPixels } } } : {}
}

const backdropSummary = (request: RenderRequest): BackdropSummaryV2 =>
    ({ base: request.recipe.backdrop.base.kind, stars: request.recipe.backdrop.stars !== null })

// Every sampler in timing.ts spaces its outbound phases evenly, so two numbers describe them all.
const phaseRange = (phases: readonly number[]): PhaseRangeV2 =>
    ({ first: phases[0] ?? 0, step: phases.length > 1 ? (phases[phases.length - 1]! - phases[0]!) / (phases.length - 1) : 0 })

export const spritesheetMetadata = (
    request: RenderRequest,
    { phases, order, grid }: AnimationPlan,
): SpritesheetMetadataV2 => {
    const { export: settings } = request.recipe
    const { width, height } = grid.frames[0]!
    return {
        schema: 'pixelplanetsplus-spritesheet@2',
        celestialType: request.recipe.celestialType,
        image: { width: grid.width, height: grid.height },
        frame: { width, height },
        grid: { count: phases.length, columns: grid.columns, rows: grid.rows, margin: settings.margin },
        phases: phaseRange(phases),
        playback: {
            direction: settings.direction, loop: true, framesPerSecond: settings.framesPerSecond,
            frameDurationMilliseconds: 1000 / settings.framesPerSecond,
            ...(settings.direction === 'ping-pong' ? { order: [...order] } : {}),
        },
        scale: settings.scale,
        transparent: isTransparent(request),
        backdrop: backdropSummary(request),
        ...postEffects(request, width),
    }
}

export const sequenceMetadata = (
    request: RenderRequest,
    width: number,
    height: number,
    phases: readonly number[],
): SequenceMetadataV2 => ({
    schema: 'pixelplanetsplus-sequence@2',
    celestialType: request.recipe.celestialType,
    frame: { width, height },
    files: { count: phases.length, prefix: sequenceFramePrefix(request.recipe), digits: SEQUENCE_FRAME_DIGITS },
    phases: request.recipe.export.direction === 'ping-pong' ? [...phases] : phaseRange(phases),
    playback: {
        direction: request.recipe.export.direction, loop: true, framesPerSecond: request.recipe.export.framesPerSecond,
        frameDurationMilliseconds: 1000 / request.recipe.export.framesPerSecond,
    },
    scale: request.recipe.export.scale,
    transparent: isTransparent(request),
    backdrop: backdropSummary(request),
    ...postEffects(request, width),
})

export const metadataBytes = (metadata: SpritesheetMetadataV2 | SequenceMetadataV2): Uint8Array =>
    strToU8(`${JSON.stringify(metadata, null, 2)}\n`)

export const placeOnSheet = (
    sheet: Uint8ClampedArray,
    sheetWidth: number,
    cell: Uint8ClampedArray,
    { x, y, width, height }: { x: number, y: number, width: number, height: number },
): void => {
    for (let row = 0; row < height; row += 1) {
        sheet.set(cell.subarray(row * width * 4, (row + 1) * width * 4), ((y + row) * sheetWidth + x) * 4)
    }
}
