import { TEXTURE_CEILING } from '../gpu'
import { isStarType, type PlanetKnobs } from '../tsl/settings'
import { DEFAULT_PULSAR, flares, hasFlow } from '../tsl/pulsar/spec'
import { isRocky } from '../tsl/ring/spec'
import { isBodysDisk } from '../tsl/star/family'
import { PLANETS, isSelfLit, type PlanetTypeId, type PlanetValues } from '../tsl/values'
import { SCENE_PACKAGE_BASE_PASSES, extraPasses } from './contract'
import { buddyOf, canonicalFrameSize, fitCanvasToArt, ringsOf, type ArtBox } from './layout'
import { BAND_ROWS } from './raster'
import { SVG_MAX_BYTES, SVG_RECT_STORE_BYTES } from './svgPaths'
import { animatedFrameCounts, playedLoops } from './timing'
import { exportTileSide } from './tiles'
import { spriteBox } from '../tsl/star/buddy'
import type { RenderRequest, SceneRecipeV3 } from './types'

export const BROWSER_STILL_LIMIT = 16_384
export const BROWSER_STILL_LIMIT_REASON = 'The browser can export PNG or SVG up to 16,384 pixels per side. Try fewer pixels, a smaller canvas, or a lower scale.'
export const isCompositeStill = (format: RenderRequest['format']): boolean => format === 'png' || format === 'svg'

export interface PreflightLimits {
    // Device limit; capped at TEXTURE_CEILING
    maxTextureDimension2D: number
    maxWorkingBytes?: number
    maxBlobBytes?: number
}

export interface PreflightEstimate {
    streamedStill: boolean
    tileSide?: number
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

/* The pulsar's bakes count twice, as the live view keeps them too. */
const frameTargetBytes = (celestialType: PlanetTypeId, side: number, knobs?: PlanetKnobs): number => {
    const metadata: PlanetValues = PLANETS[celestialType]
    const { solid, depthBuffer, beamBake } = metadata
    const pulsar = beamBake ? knobs?.pulsar ?? DEFAULT_PULSAR : null
    const baked = beamBake && pulsar ? (hasFlow(pulsar) ? beamBake.flowBytes : 0) + (!flares(pulsar) && side <= beamBake.largestSide ? beamBake.texelBytes : 0) : 0
    const bake = 2 * side * side * baked
    // A ring adds a depth buffer and, on a lit body, a shadow target.
    const ringed = ringsOf(metadata, knobs).length > 0
    return side * side * 4 * (solid || depthBuffer || ringed ? 3 : 2) + (ringed && !isSelfLit(celestialType) ? side * side * 4 : 0) + bake
}

const rockMapBytes = (type: PlanetTypeId, knobs?: PlanetKnobs): number =>
    isSelfLit(type) ? 0 : ringsOf(PLANETS[type], knobs).filter((ring) => ring.on && ring.shadow && isRocky(ring.style)).length * 3 * 1024 ** 2 * 8

const buddySprite = (type: PlanetTypeId, pixels: number, knobs: PlanetKnobs | undefined, seed: number) => {
    const place = knobs?.buddy?.exported ? buddyOf(PLANETS[type], pixels, knobs, seed) : null
    return place && spriteBox(place, true)
}
/* RGBA twice: the drawing and its GPU copy */
const buddyBytes = (type: PlanetTypeId, pixels: number, knobs: PlanetKnobs | undefined, seed: number): number => {
    const sprite = buddySprite(type, pixels, knobs, seed)
    return sprite ? sprite.width * sprite.height * 8 : 0
}
/* '' when it fits; tiles can't split the buddy's one texture */
export const buddyRefusal = ({ celestialType, pixels, knobs, seed }: Pick<SceneRecipeV3, 'celestialType' | 'pixels' | 'knobs' | 'seed'>, limits: PreflightLimits): string => {
    const sprite = buddySprite(celestialType, pixels, knobs, seed)
    const side = sprite ? Math.max(sprite.width, sprite.height) : 0
    const limit = Math.min(limits.maxTextureDimension2D, TEXTURE_CEILING)
    return side > limit ? `The scale buddy is ${side.toLocaleString('en-US')} pixels across, past this device's ${limit.toLocaleString('en-US')}. Try fewer pixels, or leave out the scale buddy.` : ''
}

const stillFrameBytes = (celestialType: PlanetTypeId, side: number, pixels: number, knobs: PlanetKnobs | undefined, seed: number): number =>
    frameTargetBytes(celestialType, side, knobs) + side * side * 4 + rockMapBytes(celestialType, knobs) + buddyBytes(celestialType, pixels, knobs, seed)

/* 0 over the limit, where the GIF renders its frames twice. */
export const gifKeptFrameBytes = (frameSide: number, frameCount: number): number => {
    const size = frameSide * frameSide * 4 * frameCount
    return size <= GIF_KEPT_FRAMES_LIMIT ? size : 0
}

const dimensions = (request: RenderRequest, textureLimit: number, limits: PreflightLimits): PreflightEstimate => {
    const canonical = canonicalFrameSize(request.recipe.celestialType, request.recipe.pixels, request.recipe.knobs, request.recipe.seed)
    const scale = request.recipe.export.scale
    const frameWidth = canonical * scale
    const frameHeight = frameWidth
    const { format } = request
    const { frames, cells } = animatedFrameCounts(request.recipe.export.frameCount * playedLoops(request.recipe), request.recipe.export.direction)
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
    const ringPass = ringsOf(PLANETS[request.recipe.celestialType], request.recipe.knobs)
        .filter((ring) => ring.on && !isBodysDisk(request.recipe.celestialType, ring)).length
    const layerPasses = request.includeLayers ? PLANETS[request.recipe.celestialType].layers.length + extraPasses(request.recipe).length + ringPass : 0
    const packageImages = format === 'scene-package' ? SCENE_PACKAGE_BASE_PASSES.length + layerPasses : 1
    const passBufferBytes = format === 'scene-package' ? outputBytes * packageImages : 0
    const renderTargetBytes = canonical * canonical * 4
    const { celestialType, pixels, knobs, seed } = request.recipe
    const textures = rockMapBytes(celestialType, knobs) + buddyBytes(celestialType, pixels, knobs, seed)
    const gpuTextureBytes = frameTargetBytes(request.recipe.celestialType, canonical, request.recipe.knobs) + textures
    // Animated frames at once: backdrop, readback, straightened copy, one readback of margin, zoomed frame
    const { backdrop } = request.recipe
    const blankBackdrop = backdrop.base.kind === 'transparent' && !backdrop.stars
    const frozenBackdropBytes = blankBackdrop ? 0 : frameBytes
    const frameWorkBytes = frozenBackdropBytes + renderTargetBytes * 3 + frameBytes
    // A blank backdrop rasterizes band by band, with no full-canvas buffer
    const canvasBackdropBytes = blankBackdrop ? 0 : outputBytes
    // SVG holds a band copy on each side of the worker; a layer pass holds a second straightened frame.
    const encoderBytes = format === 'svg' ? renderTargetBytes + canvasBackdropBytes + outputWidth * BAND_ROWS * 8 + SVG_RECT_STORE_BYTES : format === 'gif'
        ? frameWorkBytes + gifKeptFrameBytes(canonical, frames) + frameBytes + frameWidth * frameHeight + 4096 * 4 + 256 * 4 + 32_768 * 4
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
    let compressedOutputBytes = format === 'svg' ? SVG_MAX_BYTES
        : format === 'gif' ? gifFileBytes
            : format === 'png-sequence' ? frames * pngBound(frameBytes) + 65_536
                : format === 'spritesheet' ? pngBound(outputBytes) + sheetCellPngs + 65_536
                    : Math.ceil(outputBytes * packageImages * 1.01) + 65_536
    let blobBytes = format === 'spritesheet' ? pngBound(outputBytes) + sheetFramePngs + 65_536 : compressedOutputBytes
    /* gifenc grows its buffer 2× below 1 MiB and 1.125× above; old plus new in a resize total less than the counted peak. */
    const gifEncoderBytes = format === 'gif' ? Math.ceil(gifFileBytes * 1.125) + 2 * 1024 ** 2 : 0
    const singlePeak = gpuTextureBytes + encoderBytes + compressedOutputBytes + blobBytes
    const streamedStill = isCompositeStill(format) && (Math.max(canonical, outputWidth, outputHeight) > textureLimit
        || singlePeak > (limits.maxWorkingBytes ?? Infinity) || blobBytes > (limits.maxBlobBytes ?? Infinity))
    let tileSide: number | undefined
    let targetBytes = gpuTextureBytes
    let workBytes = encoderBytes + gifEncoderBytes
    if (streamedStill) {
        const bandBytes = outputWidth * BAND_ROWS * 4
        const encoding = format === 'svg' ? SVG_RECT_STORE_BYTES : bandBytes + 2 * 1024 ** 2
        const minimumPng = Math.min(compressedOutputBytes, Math.max(65_536, Math.ceil(outputPixels * 0.01)))
        const measure = (side: number, tiled: boolean) => ({
            target: frameTargetBytes(request.recipe.celestialType, side, request.recipe.knobs) + textures,
            // Padded staging and readback, straightened pixels, and at most one stitched row.
            work: (2 * Math.ceil(side / 64) * 64 + side) * side * 4
                + (tiled ? canonical * side * 4 : 0) + 2 * bandBytes + encoding + 2 * 1024 ** 2,
        })
        const full = measure(canonical, false)
        const fileReserve = format === 'png' ? 2 * minimumPng : 2 * SVG_MAX_BYTES
        const candidate = exportTileSide(textureLimit)
        if (candidate < canonical && (canonical > textureLimit
            || full.target + full.work + fileReserve > (limits.maxWorkingBytes ?? Infinity))) {
            tileSide = candidate || undefined
        }
        const chosen = tileSide ? measure(tileSide, true) : full
        targetBytes = chosen.target
        workBytes = chosen.work
        if (format === 'png') {
            const available = Math.floor(((limits.maxWorkingBytes ?? Infinity) - targetBytes - workBytes) / 2)
            // The encoder enforces this as chunks arrive.
            blobBytes = Math.min(compressedOutputBytes, Math.max(minimumPng, Math.min(limits.maxBlobBytes ?? Infinity, available)))
            compressedOutputBytes = blobBytes
        }
    }
    const peakWorkingBytes = targetBytes + workBytes + passBufferBytes + compressedOutputBytes + blobBytes

    return {
        streamedStill,
        tileSide,
        renderTarget: { width: tileSide ?? canonical, height: tileSide ?? canonical },
        frame: { width: frameWidth, height: frameHeight },
        output: { width: outputWidth, height: outputHeight, pixels: outputPixels },
        gpuTextureBytes: targetBytes,
        encoderBytes: workBytes,
        passBufferBytes,
        compressedOutputBytes,
        blobBytes,
        peakWorkingBytes,
    }
}

export const preflightRenderRequest = (request: RenderRequest, limits: PreflightLimits): PreflightResult => {
    const textureLimit = Math.min(limits.maxTextureDimension2D, TEXTURE_CEILING)
    const estimate = dimensions(request, textureLimit, limits)
    const reasons: string[] = []
    const details: string[] = []
    const deviceReason = 'That size is too big for this device. Try a smaller canvas or a lower scale.'
    const memoryReason = 'That export needs more memory than this device has. Try a smaller canvas, fewer frames, or a lower scale.'
    const reject = (reason: string, detail: string): void => {
        if (!reasons.includes(reason)) reasons.push(reason)
        details.push(detail)
    }

    if (!Number.isInteger(textureLimit) || textureLimit < 1) {
        reject(deviceReason, `Device texture/render-target limit must be a positive integer; received ${textureLimit}.`)
    } else {
        const canonical = estimate.frame.width / request.recipe.export.scale
        const edges: readonly [string, number][] = [
            ['Canonical render-target width', canonical],
            ['Canonical render-target height', canonical],
            ['Output width', estimate.output.width],
            ['Output height', estimate.output.height],
        ]
        const still = isCompositeStill(request.format)
        const ceiling = still ? BROWSER_STILL_LIMIT : textureLimit
        const reach = reachReason(request.recipe.celestialType, request.recipe.knobs, canonical, textureLimit)
        if (!still && reach && canonical > textureLimit) reject(reach, `The body's frame is ${canonical}px across.`)
        if (still && canonical > textureLimit && !estimate.tileSide) {
            reject('This device cannot render the tiles needed for this PNG or SVG. The browser limit is 16,384 pixels per side.',
                `The device limit of ${textureLimit}px cannot fit an 8px dither-aligned tile.`)
        }
        const tooBig = buddyRefusal(request.recipe, limits)
        if (tooBig) reject(tooBig, 'The scale buddy is drawn as one texture.')
        for (const [label, value] of edges) {
            if (value > ceiling) reject(still ? BROWSER_STILL_LIMIT_REASON : deviceReason, `${label} ${value}px exceeds the export ceiling of ${ceiling}px.`)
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

export const isReachRefusal = (reason: string): boolean => /^(With its (ring|corona|glow)|The scale buddy)/.test(reason)
/* '' for a body that nothing widens */
const reachReason = (type: PlanetTypeId, knobs: PlanetKnobs | undefined, side: number, limit: number): string => {
    const across = `picture is ${side.toLocaleString('en-US')} pixels across, past this device's ${limit.toLocaleString('en-US')}. Try fewer pixels,`
    const ringed = ringsOf(PLANETS[type], knobs).length > 0
    const air = type === 'star' ? 'corona' : 'glow'
    return isStarType(type) ? `With its ${air}${ringed ? ' and rings' : ''}, this star's ${across} ${ringed ? `a shorter ${air}, or a closer or narrower ring` : `or a shorter ${air}`}${knobs?.buddy?.on && knobs.buddy.exported ? ', or leave out the scale buddy' : ''}.`
        : ringed ? `With its ring, this planet's ${across} or a closer or narrower ring.` : ''
}

export const compositePreviewSide = (
    celestialType: PlanetTypeId, pixels: number, limits: PreflightLimits, knobs: PlanetKnobs | undefined, seed: number,
): number => {
    const canonical = canonicalFrameSize(celestialType, pixels, knobs, seed)
    const max = Math.min(limits.maxTextureDimension2D, TEXTURE_CEILING)
    if (canonical > BROWSER_STILL_LIMIT || max < 1) return 0
    const fits = (side: number): boolean => stillFrameBytes(celestialType, side, pixels, knobs, seed) <= (limits.maxWorkingBytes ?? Infinity)
    if (canonical <= max && fits(canonical)) return canonical
    let side = Math.min(max, 1024)
    while (side > 0 && !fits(side)) side = Math.floor(side / 2)
    return side
}

/* '' when an untiled format can preview the canonical frame. */
export const previewRefusal = (celestialType: PlanetTypeId, pixels: number, limits: PreflightLimits, knobs: PlanetKnobs | undefined, seed: number): string => {
    const side = canonicalFrameSize(celestialType, pixels, knobs, seed)
    const limit = Math.min(limits.maxTextureDimension2D, TEXTURE_CEILING)
    if (side > limit) {
        return reachReason(celestialType, knobs, side, limit)
            || `At ${pixels} pixels this planet is too big to preview on this device. Try fewer pixels.`
    }
    // The same bytes a still export counts, so an admitted still always previews
    const bytes = stillFrameBytes(celestialType, side, pixels, knobs, seed)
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
    const canvas = fitCanvasToArt(canonicalFrameSize(recipe.celestialType, recipe.pixels, recipe.knobs, recipe.seed), recipe.export.scale,
        ringsOf(PLANETS[recipe.celestialType], recipe.knobs).some((ring) => !ring.on) ? null : art)
    const fitted = { ...request, recipe: { ...recipe, canvas, body: { ...recipe.body, center: [0.5, 0.5] as const } } }
    const result = preflightRenderRequest(fitted, limits)
    return result.admitted
        ? { canvas }
        : { refusal: result.reasons.includes(BROWSER_STILL_LIMIT_REASON) ? BROWSER_STILL_LIMIT_REASON
            : `A fitted canvas would be ${canvas.width} × ${canvas.height} px, too big to export on this device. Try a lower zoom or fewer pixels.` }
}
