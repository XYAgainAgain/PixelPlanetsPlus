import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction

import { BROWSER_STILL_LIMIT_REASON, compositePreviewSide, gifKeptFrameBytes, preflightRenderRequest, previewRefusal, proposeFit } from './preflight'
import { SCENE_PACKAGE_BASE_PASSES } from './contract'
import { SEEDED_DEAD } from '../tsl/deadStar/choice'
import { DEFAULT_KNOBS } from '../tsl/settings'
import { loadModel } from '../tsl/star/family'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import type { RenderRequest, SceneRecipeV3 } from './types'

const request = (overrides: Partial<SceneRecipeV3['canvas'] & { pixels: number, frameCount: number, columns: number, margin: number }> = {}, format: RenderRequest['format'] = 'png'): RenderRequest => ({
    id: 'test',
    format,
    includeMetadata: true,
    includeLayers: false,
    recipe: {
        schema: 'pixelplanetsplus-scene@3',
        celestialType: 'terranWet',
        canvas: { width: overrides.width ?? 256, height: overrides.height ?? 256 },
        body: { center: [0.5, 0.5], phase: 0, rotation: 0, light: [0.2, 0.2] },
        seed: 1,
        pixels: overrides.pixels ?? 128,
        palette: [],
        layers: [],
        dither: true,
        backdrop: { base: { kind: 'transparent' }, stars: null },
        export: {
            scale: 1,
            frameCount: overrides.frameCount ?? 1,
            columns: overrides.columns ?? 1,
            margin: overrides.margin ?? 0,
            startPhase: 0,
            endPhase: 1,
            direction: 'forward',
            framesPerSecond: 12,
        },
        effects: [],
    },
})

describe('export preflight', () => {
    it('falls back to streaming for working or file memory at the texture ceiling', () => {
        const limits = { maxTextureDimension2D: 8192, maxWorkingBytes: 512 * 1024 ** 2 }
        for (const format of ['png', 'svg'] as const) {
            const base = request({ width: 8192, height: 8192 }, format)
            const solid: RenderRequest = {
                ...base,
                recipe: { ...base.recipe, backdrop: { base: { kind: 'solid', color: '#000000' }, stars: null } },
            }
            const result = preflightRenderRequest(solid, limits)
            expect(result.admitted).toBe(true)
            expect(result.estimate.streamedStill).toBe(true)
            expect(preflightRenderRequest(solid, { maxTextureDimension2D: 8192 }).estimate.streamedStill).toBe(false)
        }
        const constrained = preflightRenderRequest(request({ width: 2048, height: 2048 }), {
            maxTextureDimension2D: 8192, maxBlobBytes: 8 * 1024 ** 2,
        })
        expect(constrained.admitted).toBe(true)
        expect(constrained.estimate.streamedStill).toBe(true)
    })

    it('tiles streamed stills when their full target or readback would exceed the memory budget', () => {
        const limits = { maxTextureDimension2D: 8192, maxWorkingBytes: 512 * 1024 ** 2 }
        for (const format of ['png', 'svg'] as const) {
            const large = request({ pixels: 8000, width: 16000, height: 16000 }, format)
            const result = preflightRenderRequest(large, limits)
            expect(result.admitted).toBe(true)
            expect(result.estimate.tileSide).toBe(512)
        }
        const invalid = preflightRenderRequest(request({ pixels: 8193 }), { maxTextureDimension2D: -1 })
        expect(invalid.admitted).toBe(false)
        expect(invalid.estimate.renderTarget.width).toBeGreaterThan(0)
    })

    it('requires a useful file budget before starting a large PNG', () => {
        const limits = { maxTextureDimension2D: 8192, maxBlobBytes: 512 * 1024 }
        const result = preflightRenderRequest(request({ width: 16384, height: 16384 }), limits)
        expect(result.admitted).toBe(false)
        expect(result.reasons[0]).toMatch(/more memory/)
        expect(result.estimate.blobBytes).toBeGreaterThan(limits.maxBlobBytes)
    })

    it('reduces the still preview while fitting the canvas from full-resolution bounds', () => {
        const limits = { maxTextureDimension2D: 8192, maxWorkingBytes: 512 * 1024 ** 2 }
        expect(compositePreviewSide('terranWet', 15378, limits, undefined, 1)).toBe(1024)
        expect(compositePreviewSide('terranWet', 1300, limits, undefined, 1)).toBe(1300)
        expect(compositePreviewSide('terranWet', 16385, limits, undefined, 1)).toBe(0)
        const wide = request({ pixels: 15378 }, 'svg')
        expect(proposeFit(wide, { x: 12, y: 1000, width: 15000, height: 12000 }, limits))
            .toEqual({ canvas: { width: 15000, height: 12000 } })
    })

    it('admits an obviously safe request', () => {
        expect(preflightRenderRequest(request(), { maxTextureDimension2D: 4096 }).admitted).toBe(true)
    })

    it('admits composite stills through 16384 and keeps Scene Packages at the texture limit', () => {
        const limits = { maxTextureDimension2D: 16384, maxWorkingBytes: 512 * 1024 ** 2, maxBlobBytes: 512 * 1024 ** 2 }
        for (const format of ['png', 'svg'] as const) {
            const result = preflightRenderRequest(request({ width: 16384, height: 16384 }, format), limits)
            expect(result.admitted).toBe(true)
            expect(result.estimate.streamedStill).toBe(true)
            expect(result.estimate.peakWorkingBytes).toBeLessThanOrEqual(limits.maxWorkingBytes)
            expect(preflightRenderRequest(request({ width: 16385 }, format), limits).reasons[0]).toBe(BROWSER_STILL_LIMIT_REASON)
        }
        const packed = preflightRenderRequest(request({ width: 8193 }, 'scene-package'), limits)
        expect(packed.admitted).toBe(false)
        expect(packed.details.join(' ')).toMatch(/Output width 8193px exceeds the export ceiling of 8192px/)
    })

    it('answers the same for a WebGPU default-limit device and a big WebGL2 device', () => {
        for (const width of [4096, 8192, 8193, 12000]) {
            const webGpu = preflightRenderRequest(request({ width }), { maxTextureDimension2D: 8192 })
            const webGl = preflightRenderRequest(request({ width }), { maxTextureDimension2D: 32768 })
            expect(webGl.admitted).toBe(webGpu.admitted)
            expect(webGl.details).toEqual(webGpu.details)
        }
    })

    it('sizes the tiled allocation independently of the canonical frame and keeps the preview ceiling', () => {
        const limits = { maxTextureDimension2D: 2048 }
        const large = request({ pixels: 8193, width: 16384, height: 16384 }, 'svg')
        const result = preflightRenderRequest(large, limits)
        expect(result.admitted).toBe(true)
        expect(result.estimate).toMatchObject({ renderTarget: { width: 512, height: 512 }, frame: { width: 8193, height: 8193 } })
        expect(result.estimate.encoderBytes).toBeGreaterThan(8193 * 512 * 4)
        expect(preflightRenderRequest(large, { ...limits, maxWorkingBytes: result.estimate.peakWorkingBytes - 1 }).reasons[0])
            .toMatch(/more memory/)
        expect(previewRefusal('terranWet', 8193, limits, undefined, 1)).toMatch(/too big to preview/)
        expect(preflightRenderRequest(request({ pixels: 2049 }, 'gif'), limits).admitted).toBe(false)
    })

    it('sizes a Ping-Pong sheet by its cells and counts every frame of a sequence packed beside it', () => {
        const pingPong = (includeSequence: boolean): RenderRequest => {
            const base = request({ pixels: 256, frameCount: 126, columns: 8 }, 'spritesheet')
            return { ...base, includeSequence, recipe: { ...base.recipe, export: { ...base.recipe.export, direction: 'ping-pong' } } }
        }
        const limits = { maxTextureDimension2D: 8192 }
        const sheet = preflightRenderRequest(pingPong(false), limits).estimate
        const both = preflightRenderRequest(pingPong(true), limits).estimate
        expect(sheet.output.height).toBe(Math.ceil(64 / 8) * sheet.frame.height)
        const frameBytes = sheet.frame.width * sheet.frame.height * 4
        expect(both.compressedOutputBytes - sheet.compressedOutputBytes).toBeGreaterThanOrEqual(64 * frameBytes)
        expect(both.compressedOutputBytes - sheet.compressedOutputBytes).toBeLessThan(65 * frameBytes * 1.01 + 65 * 1024)
        expect(both.blobBytes - sheet.blobBytes).toBeGreaterThanOrEqual(126 * frameBytes)
    })

    it('counts the cell PNGs of Both in One once, so a 96-frame 512 px sheet fits the 512 MiB fallback', () => {
        const base = request({ pixels: 512, frameCount: 96, columns: 12 }, 'spritesheet')
        const result = preflightRenderRequest({ ...base, includeSequence: true },
            { maxTextureDimension2D: 8192, maxWorkingBytes: 512 * 1024 ** 2, maxBlobBytes: 512 * 1024 ** 2 })
        expect(result.estimate.output).toMatchObject({ width: 6144, height: 4096 })
        expect(result.admitted).toBe(true)
    })

    it('holds spritesheets and animated frames to the same ceiling', () => {
        const sheet = preflightRenderRequest(request({ pixels: 1100, frameCount: 8, columns: 8 }, 'spritesheet'), { maxTextureDimension2D: 16384 })
        expect(sheet.admitted).toBe(false)
        expect(sheet.details.join(' ')).toMatch(/Output width 8800px exceeds the export ceiling of 8192px/)
    })

    it('keeps memory diagnostics out of the visitor-facing reason', () => {
        const result = preflightRenderRequest(request({ frameCount: 64 }, 'gif'), {
            maxTextureDimension2D: 4096,
            maxWorkingBytes: 1,
            maxBlobBytes: 1,
        })
        expect(result.reasons).toEqual([
            'That export needs more memory than this device has. Try a smaller canvas, fewer frames, or a lower scale.',
        ])
        expect(result.details).toHaveLength(2)
        expect(result.details.join(' ')).toMatch(/working memory.*Blob memory/)
    })

    it('estimates monotonically with canvas size and frame count', () => {
        const small = preflightRenderRequest(request({ width: 256, height: 256, frameCount: 2 }), { maxTextureDimension2D: 4096 }).estimate
        const large = preflightRenderRequest(request({ width: 512, height: 512, frameCount: 4 }), { maxTextureDimension2D: 4096 }).estimate
        const animatedSmall = preflightRenderRequest(request({ frameCount: 2 }, 'gif'), { maxTextureDimension2D: 4096 }).estimate
        const animatedLarge = preflightRenderRequest(request({ frameCount: 4 }, 'gif'), { maxTextureDimension2D: 4096 }).estimate
        expect(large.output.pixels).toBeGreaterThan(small.output.pixels)
        expect(animatedLarge.compressedOutputBytes).toBeGreaterThan(animatedSmall.compressedOutputBytes)
    })

    it('counts every Scene Package image the exporter writes, plus every possible layer pass', () => {
        const canvasBytes = 256 * 256 * 4
        const packaged = (includeLayers: boolean) => preflightRenderRequest(
            { ...request({}, 'scene-package'), includeLayers }, { maxTextureDimension2D: 4096 }).estimate
        expect(SCENE_PACKAGE_BASE_PASSES.map((pass) => pass.name)).toEqual(['composite.png', 'body.png', 'background.png', 'silhouette.png'])
        expect(packaged(false).passBufferBytes).toBe(canvasBytes * 4)
        expect(packaged(true).passBufferBytes).toBe(canvasBytes * (4 + PLANETS.terranWet.layers.length))
    })

    it('counts the ash and atmosphere passes in Scene Package layer passes only when they are on', () => {
        const canvasBytes = 256 * 256 * 4
        const base = request({}, 'scene-package')
        const lava = (on: boolean, atmosphere = false) => preflightRenderRequest({
            ...base,
            includeLayers: true,
            recipe: {
                ...base.recipe,
                celestialType: 'lavaWorld',
                knobs: { scale: 1, detail: 0, cover: null, ringRoll: 0, ringPitch: 0, tip: 0, pivot: 0, ash: { on }, atmosphere },
            },
        }, { maxTextureDimension2D: 4096 }).estimate
        const basePasses = 4 + PLANETS.lavaWorld.layers.length
        expect(lava(true).passBufferBytes).toBe(canvasBytes * (basePasses + 1))
        expect(lava(true, true).passBufferBytes).toBe(canvasBytes * (basePasses + 2))
        expect(lava(false).passBufferBytes).toBe(canvasBytes * basePasses)
    })

    it('counts a still frame\'s straightened copy, and a full-canvas backdrop only when the backdrop has something to draw', () => {
        const still = (format: RenderRequest['format'], backdrop: SceneRecipeV3['backdrop']) => {
            const base = request({}, format)
            return preflightRenderRequest({ ...base, recipe: { ...base.recipe, backdrop } }, { maxTextureDimension2D: 4096 }).estimate
        }
        const canvasBytes = 256 * 256 * 4
        const blank = still('png', { base: { kind: 'transparent' }, stars: null })
        expect(blank.encoderBytes).toBe(blank.renderTarget.width ** 2 * 4)
        expect(still('png', { base: { kind: 'solid', color: '#000000' }, stars: null }).encoderBytes - blank.encoderBytes).toBe(canvasBytes)
        for (const format of ['svg', 'scene-package'] as const) {
            const starry = { base: { kind: 'transparent' as const }, stars: { seed: 1, density: 1, brightness: 1, starScale: 1, specialStarMix: 0.5 } }
            expect(still(format, starry).encoderBytes - still(format, { base: { kind: 'transparent' }, stars: null }).encoderBytes).toBe(canvasBytes)
        }
    })

    it('counts every simultaneous GIF buffer, including the frozen backdrop and the transferred RGBA', () => {
        const transparent = request({ pixels: 100, frameCount: 4 }, 'gif')
        const starry: RenderRequest = {
            ...transparent,
            recipe: { ...transparent.recipe, backdrop: { base: { kind: 'solid', color: '#000000' }, stars: { seed: 1, density: 1, brightness: 1, starScale: 1, specialStarMix: 0.5 } } },
        }
        const frameBytes = 100 * 100 * 4
        const bare = preflightRenderRequest(transparent, { maxTextureDimension2D: 4096 }).estimate
        const withBackdrop = preflightRenderRequest(starry, { maxTextureDimension2D: 4096 }).estimate
        expect(bare.encoderBytes).toBe(frameBytes * 3 + frameBytes * 4 + frameBytes + frameBytes + 100 * 100 + 4096 * 4 + 256 * 4 + 32_768 * 4
            + Math.ceil(bare.compressedOutputBytes * 1.125) + 2 * 1024 ** 2)
        expect(withBackdrop.encoderBytes - bare.encoderBytes).toBe(frameBytes)
        expect(gifKeptFrameBytes(2048, 60)).toBe(0)
        // gifenc 1.0.3: one 512 px frame of high-entropy indices encodes to 361,086 bytes
        expect(preflightRenderRequest(request({ pixels: 512, frameCount: 1 }, 'gif'), { maxTextureDimension2D: 4096 }).estimate.compressedOutputBytes)
            .toBeGreaterThanOrEqual(361_086)
    })

    it('counts what a stored ZIP keeps alive: every encoded frame and the finished Blob', () => {
        const sequence = preflightRenderRequest(request({ pixels: 400, frameCount: 400 }, 'png-sequence'), { maxTextureDimension2D: 8192 }).estimate
        expect(sequence.compressedOutputBytes).toBeGreaterThanOrEqual(400 * sequence.frame.width * sequence.frame.height * 4)
        expect(sequence.blobBytes).toBe(sequence.compressedOutputBytes)
        expect(sequence.peakWorkingBytes).toBe(sequence.gpuTextureBytes + sequence.encoderBytes + sequence.compressedOutputBytes + sequence.blobBytes)
    })

    it("counts the pulsar's depth buffer, and the live and export beam bakes while the frame is small enough to bake", () => {
        const pulsar = (pixels: number) => {
            const base = request({ pixels })
            return preflightRenderRequest({ ...base, recipe: { ...base.recipe, celestialType: 'pulsar' } }, { maxTextureDimension2D: 8192 }).estimate
        }
        const { largestSide, texelBytes } = PLANETS.pulsar.beamBake
        const baking = pulsar(600)
        const side = baking.renderTarget.width
        expect(side).toBeLessThanOrEqual(largestSide)
        expect(baking.gpuTextureBytes).toBe(side * side * 4 * 3 + 2 * side * side * texelBytes)
        // Default beams reach 0.98 body widths: 2156 px
        const large = pulsar(1100)
        expect(large.renderTarget.width).toBeGreaterThan(largestSide)
        expect(large.gpuTextureBytes).toBe(large.renderTarget.width ** 2 * 4 * 3)
    })

    it('refuses a preview whose canonical frame the device cannot render', async () => {
        await loadModel('deadStar')
        expect(previewRefusal('legacyRingedGasGiant', 2048, { maxTextureDimension2D: 4096 }, undefined, 1)).toMatch(/too big to preview/)
        expect(previewRefusal('legacyRingedGasGiant', 1024, { maxTextureDimension2D: 4096 }, undefined, 1)).toBe('')
        expect(previewRefusal('terranWet', 4096, { maxTextureDimension2D: 16384, maxWorkingBytes: 64 * 1024 ** 2 }, undefined, 1)).toMatch(/more memory/)
        // Firefox and Safari report no deviceMemory: 512 MiB budget
        const limits = { maxTextureDimension2D: 8192, maxWorkingBytes: 512 * 1024 ** 2 }
        for (const type of Object.keys(PLANETS) as PlanetTypeId[]) {
            for (const pixels of [626, 1024, 2048]) {
                const base = request({ width: 64, height: 64, pixels })
                const still = preflightRenderRequest({ ...base, recipe: { ...base.recipe, celestialType: type } }, limits)
                if (!still.estimate.tileSide) expect(previewRefusal(type, pixels, limits, undefined, 1) === '').toBe(still.admitted)
            }
        }
        expect(previewRefusal('legacyRingedGasGiant', 2048, limits, undefined, 1)).toBe('')
    })

    it('refuses a scale buddy wider than one texture, which tiles cannot split', async () => {
        await loadModel('deadStar')
        const blank = request()
        const at = (pixels: number, exported: boolean): RenderRequest => ({ ...blank, recipe: {
            ...blank.recipe, celestialType: 'deadStar', seed: 5, pixels,
            knobs: { ...DEFAULT_KNOBS, dead: { ...SEEDED_DEAD, preset: 'janus' }, buddy: { on: true, pick: null, exported } },
        } })
        const reasons = (pixels: number, exported: boolean, limit: number) => preflightRenderRequest(at(pixels, exported), { maxTextureDimension2D: limit }).reasons
        expect(reasons(2048, true, 4096)).toEqual([expect.stringMatching(/^The scale buddy is .* leave out the scale buddy\.$/)])
        expect([reasons(2048, false, 4096), reasons(1024, true, 4096), reasons(2048, true, 8192)]).toEqual([[], [], []])
    })

    it('proposes a fit only when the fitted canvas could export', () => {
        const zoomed = (scale: 1 | 24): RenderRequest => {
            const base = request({ pixels: 2048 })
            return { ...base, recipe: { ...base.recipe, body: { ...base.recipe.body, center: [0.2, 0.7] }, export: { ...base.recipe.export, scale } } }
        }
        const limits = { maxTextureDimension2D: 8192 }
        expect(proposeFit(zoomed(24), null, limits)).toEqual({
            refusal: BROWSER_STILL_LIMIT_REASON,
        })
        expect(proposeFit(zoomed(1), { x: 10, y: 20, width: 300, height: 200 }, limits)).toEqual({ canvas: { width: 300, height: 200 } })
    })

    it('never mutates or reduces a blocked request', () => {
        const blocked = request({ pixels: 4097, frameCount: 64 }, 'gif')
        const before = structuredClone(blocked)
        const result = preflightRenderRequest(blocked, { maxTextureDimension2D: 4096 })
        expect(result.admitted).toBe(false)
        expect(blocked).toEqual(before)
        expect(result.estimate.frame.width).toBe(4097)
    })
})
