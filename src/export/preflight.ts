import { TEXTURE_CEILING } from '../gpu'
import type { PlanetKnobs } from '../tsl/settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../tsl/values'
import { SCENE_PACKAGE_BASE_PASSES } from './contract'
import { canonicalFrameSize, fitCanvasToArt, ringOf, type ArtBox } from './layout'
import { BAND_ROWS } from './raster'
import { SVG_MAX_BYTES, SVG_RECT_STORE_BYTES } from './svgPaths'
import { animatedFrameCounts } from './timing'
import type { RenderRequest } from './types'

export interface PreflightLimits {
    // Device limit; capped at TEXTURE_CEILING
    maxTextureDimension2D: number
    maxWorkingBytes?: number
    maxBlobBytes?: number
}

export interface PreflightEstimate {
    renderTarget: { width: number, height: number }
    frame: { width: number, height: number }
    output: { width: number, height: number, pixels: number }
    gpuTextureBytes: number
    encoderBytes: number
    passBufferBytes: number
    compressedOutputBytes: number
    blobBytes: number
    peakWorkingBytes: number
}

export interface PreflightResult {
    admitted: boolean
    reasons: readonly string[]
    details: readonly string[]
    estimate: PreflightEstimate
}

const bytes = (value: number): string => {
    const mib = value / (1024 * 1024)
    return mib >= 1024 ? `${(mib / 1024).toFixed(2)} GiB` : `${mib.toFixed(2)} MiB`
}

const GIF_KEPT_FRAMES_LIMIT = 96 * 1024 * 1024
// LZW: at most one 12-bit code per 8-bit index, a clear code per 4093 codes, a length byte per 255 bytes
const GIF_BYTES_PER_INDEX = 1.51
const pngBound = (bytes: number): number => Math.ceil(bytes * 1.01) + 1024

/* A depth buffer comes with a solid body or depth-sorted layers. The beam bake counts twice, as the live view keeps one too, while the frame is small enough for it. */
const frameTargetBytes = (celestialType: PlanetTypeId, side: number, knobs?: PlanetKnobs): number => {
    const metadata: PlanetValues = PLANETS[celestialType]
    const { solid, depthBuffer, beamBake } = metadata
    const bake = beamBake && side <= beamBake.largestSide ? 2 * side * side * beamBake.texelBytes : 0
    // A ring adds its depth buffer and its shadow target.
    const ringed = ringOf(metadata, knobs) !== null
    return side * side * 4 * (solid || depthBuffer || ringed ? 3 : 2) + (ringed ? side * side * 4 : 0) + bake
}

const stillFrameBytes = (celestialType: PlanetTypeId, side: number, knobs?: PlanetKnobs): number =>
    frameTargetBytes(celestialType, side, knobs) + side * side * 4

/* Bytes of frames kept between passes, or 0 over the limit, where the GIF renders them twice. */
export const gifKeptFrameBytes = (frameSide: number, frameCount: number): number => {
    const size = frameSide * frameSide * 4 * frameCount
    return size <= GIF_KEPT_FRAMES_LIMIT ? size : 0
}

const dimensions = (request: RenderRequest): PreflightEstimate => {
    const canonical = canonicalFrameSize(request.recipe.celestialType, request.recipe.pixels, request.recipe.knobs)
    const scale = request.recipe.export.scale
    const frameWidth = canonical * scale
    const frameHeight = frameWidth
    const { format } = request
    const { frames, cells } = animatedFrameCounts(request.recipe.export.frameCount, request.recipe.export.direction)
    const sequence = format === 'spritesheet' && request.includeSequence === true
    let outputWidth = frameWidth
    let outputHeight = frameHeight

    if (format === 'png' || format === 'svg' || format === 'scene-package') {
        outputWidth = request.recipe.canvas.width
        outputHeight = request.recipe.canvas.height
    } else if (format === 'spritesheet') {
        const columns = request.recipe.export.columns
        const rows = Math.ceil(cells / columns)
        const margin = request.recipe.export.margin
        outputWidth = columns * frameWidth + (columns + 1) * margin
        outputHeight = rows * frameHeight + (rows + 1) * margin
    }

    const outputPixels = outputWidth * outputHeight
    const frameBytes = frameWidth * frameHeight * 4
    const outputBytes = outputPixels * 4
    // Hidden layers count too, so the estimate is an upper bound
    const ringPass = ringOf(PLANETS[request.recipe.celestialType], request.recipe.knobs)?.on ? 1 : 0
    const layerPasses = request.includeLayers ? PLANETS[request.recipe.celestialType].layers.length + ringPass : 0
    const packageImages = format === 'scene-package' ? SCENE_PACKAGE_BASE_PASSES.length + layerPasses : 1
    const passBufferBytes = format === 'scene-package' ? outputBytes * packageImages : 0
    const renderTargetBytes = canonical * canonical * 4
    const gpuTextureBytes = frameTargetBytes(request.recipe.celestialType, canonical, request.recipe.knobs)
    // Animated frames at once: backdrop, readback, straightened copy, one readback of margin, zoomed frame
    const { backdrop } = request.recipe
    const blankBackdrop = backdrop.base.kind === 'transparent' && !backdrop.stars
    const frozenBackdropBytes = blankBackdrop ? 0 : frameBytes
    const frameWorkBytes = frozenBackdropBytes + renderTargetBytes * 3 + frameBytes
    // A blank backdrop rasterizes band by band, with no full-canvas buffer
    const canvasBackdropBytes = blankBackdrop ? 0 : outputBytes
    // SVG's 8 bytes per band pixel are a band copy each side; a scene package's layer pass holds a second straightened frame.
    const encoderBytes = format === 'svg' ? renderTargetBytes + canvasBackdropBytes + outputWidth * BAND_ROWS * 8 + SVG_RECT_STORE_BYTES : format === 'gif'
        ? frameWorkBytes + gifKeptFrameBytes(canonical, request.recipe.export.frameCount) + frameBytes + frameWidth * frameHeight + 4096 * 4 + 256 * 4 + 32_768 * 4
        : format === 'spritesheet'
            ? frameWorkBytes + outputBytes + (sequence ? frameBytes : 0)
            : format === 'png-sequence'
                ? frameWorkBytes + frameBytes
                : renderTargetBytes * (format === 'scene-package' && request.includeLayers ? 2 : 1) + canvasBackdropBytes
    const gifFileBytes = frames * (Math.ceil(frameWidth * frameHeight * GIF_BYTES_PER_INDEX) + 64) + 65_536
    // Both in One: cells encode once, but the archive holds a PNG per played frame
    const sheetCellPngs = sequence ? cells * pngBound(frameBytes) : 0
    const sheetFramePngs = sequence ? frames * pngBound(frameBytes) : 0
    // A stored ZIP's parts are those same arrays, so it adds nothing
    const compressedOutputBytes = format === 'svg' ? SVG_MAX_BYTES
        : format === 'gif' ? gifFileBytes
            : format === 'png-sequence' ? frames * pngBound(frameBytes) + 65_536
                : format === 'spritesheet' ? pngBound(outputBytes) + sheetCellPngs + 65_536
                    : Math.ceil(outputBytes * packageImages * 1.01) + 65_536
    const blobBytes = format === 'spritesheet' ? pngBound(outputBytes) + sheetFramePngs + 65_536 : compressedOutputBytes
    /* gifenc grows its buffer 2× below 1 MiB and 1.125× above. A resize's old plus new buffers total less than the capacity, its trimmed copy, and the end Blob. */
    const gifEncoderBytes = format === 'gif' ? Math.ceil(gifFileBytes * 1.125) + 2 * 1024 ** 2 : 0
    const peakWorkingBytes = gpuTextureBytes + encoderBytes + gifEncoderBytes + passBufferBytes + compressedOutputBytes + blobBytes

    return {
        renderTarget: { width: canonical, height: canonical },
        frame: { width: frameWidth, height: frameHeight },
        output: { width: outputWidth, height: outputHeight, pixels: outputPixels },
        gpuTextureBytes,
        encoderBytes: encoderBytes + gifEncoderBytes,
        passBufferBytes,
        compressedOutputBytes,
        blobBytes,
        peakWorkingBytes,
    }
}

export const preflightRenderRequest = (request: RenderRequest, limits: PreflightLimits): PreflightResult => {
    const estimate = dimensions(request)
    const reasons: string[] = []
    const details: string[] = []
    const textureLimit = Math.min(limits.maxTextureDimension2D, TEXTURE_CEILING)
    const deviceReason = 'That size is too big for this device. Try a smaller canvas or a lower scale.'
    const memoryReason = 'That export needs more memory than this device has. Try a smaller canvas, fewer frames, or a lower scale.'
    const reject = (reason: string, detail: string): void => {
        if (!reasons.includes(reason)) reasons.push(reason)
        details.push(detail)
    }

    if (!Number.isInteger(textureLimit) || textureLimit < 1) {
        reject(deviceReason, `Device texture/render-target limit must be a positive integer; received ${textureLimit}.`)
    } else {
        const edges: readonly [string, number][] = [
            ['Canonical render-target width', estimate.renderTarget.width],
            ['Canonical render-target height', estimate.renderTarget.height],
            ['Output width', estimate.output.width],
            ['Output height', estimate.output.height],
        ]
        const ring = ringOf(PLANETS[request.recipe.celestialType], request.recipe.knobs)
        if (ring && estimate.renderTarget.width > textureLimit) {
            reject(ringReason(estimate.renderTarget.width, textureLimit), `The ring's frame is ${estimate.renderTarget.width}px across.`)
        }
        for (const [label, value] of edges) {
            if (value > textureLimit) reject(deviceReason, `${label} ${value}px exceeds the export ceiling of ${textureLimit}px.`)
        }
    }

    if (limits.maxWorkingBytes !== undefined && estimate.peakWorkingBytes > limits.maxWorkingBytes) {
        reject(memoryReason, `Worst-case working memory ${bytes(estimate.peakWorkingBytes)} exceeds the configured limit of ${bytes(limits.maxWorkingBytes)}.`)
    }
    if (limits.maxBlobBytes !== undefined && estimate.blobBytes > limits.maxBlobBytes) {
        reject(memoryReason, `Worst-case Blob memory ${bytes(estimate.blobBytes)} exceeds the configured limit of ${bytes(limits.maxBlobBytes)}.`)
    }

    return { admitted: reasons.length === 0, reasons, details, estimate }
}

export const isRingRefusal = (reason: string): boolean => reason.startsWith('With its ring')
const ringReason = (side: number, limit: number): string =>
    `With its ring, this planet's picture is ${side.toLocaleString('en-US')} pixels across, past this device's ${limit.toLocaleString('en-US')}. Try fewer pixels, or a closer or narrower ring.`

/* '' when the composer can preview this planet. Previews render only the canonical frame. */
export const previewRefusal = (celestialType: PlanetTypeId, pixels: number, limits: PreflightLimits, knobs?: PlanetKnobs): string => {
    const side = canonicalFrameSize(celestialType, pixels, knobs)
    const limit = Math.min(limits.maxTextureDimension2D, TEXTURE_CEILING)
    if (side > limit) {
        return ringOf(PLANETS[celestialType], knobs)
            ? ringReason(side, limit)
            : `At ${pixels} pixels this planet is too big to preview on this device. Try fewer pixels.`
    }
    // Counted as a still export is, so a planet PNG admits always previews
    const bytes = stillFrameBytes(celestialType, side, knobs)
    return limits.maxWorkingBytes !== undefined && bytes > limits.maxWorkingBytes
        ? `At ${pixels} pixels this planet needs more memory to preview than this device has. Try fewer pixels.`
        : ''
}

export const proposeFit = (
    request: RenderRequest,
    art: ArtBox | null,
    limits: PreflightLimits,
): { canvas: { width: number, height: number } } | { refusal: string } => {
    const { recipe } = request
    const canvas = fitCanvasToArt(canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs), recipe.export.scale, art)
    const fitted = { ...request, recipe: { ...recipe, canvas, body: { ...recipe.body, center: [0.5, 0.5] as const } } }
    return preflightRenderRequest(fitted, limits).admitted
        ? { canvas }
        : { refusal: `A fitted canvas would be ${canvas.width} × ${canvas.height} px, too big to export on this device. Try a lower zoom or fewer pixels.` }
}
