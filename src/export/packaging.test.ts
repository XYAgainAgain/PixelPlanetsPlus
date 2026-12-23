import { unzipSync } from 'fflate'
import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
// Node's, for the time zone test; the project carries no Node types.
declare const process: { env: Record<string, string | undefined> }

import { createBackdropRasterizer } from './backdrop'
import { animationPlan, playbackPhases, sequenceMetadata, spritesheetMetadata } from './animated'
import { storeZip } from './archive'
import { HISTOGRAM_SIZE, buildGifPalette, countGifColors, createGifColorCounts, indexGifFrame } from './gifPalette'
import { createSpritesheetGrid } from './layout'
import { bodyLocalToLightUv, lightUvToBodyLocal } from './runtime'
import { exportFilename, sequenceFrameFilename } from './filenames'
import { MATCH_PLANET_SPEED, STYLE_IDS, loopsToMove, standingRing, type StyleId } from '../tsl/ring/spec'
import { DEFAULT_KNOBS } from '../tsl/settings'
import { playedLoops, ringLoops } from './timing'
import type { ExportFormat, RenderRequest, SceneRecipeV3, SequenceMetadataV2, SpritesheetMetadataV2 } from './types'

const recipe = (overrides: Partial<SceneRecipeV3['export']> = {}): SceneRecipeV3 => ({
    schema: 'pixelplanetsplus-scene@3',
    celestialType: 'terranWet',
    canvas: { width: 32, height: 24 },
    body: { center: [0.5, 0.5], phase: 0, rotation: 0, light: [0.39, 0.39] },
    seed: 7,
    pixels: 32,
    palette: [['#112233', '#445566']],
    layers: [{ id: 'land', visible: true }],
    dither: true,
    backdrop: { base: { kind: 'transparent' }, stars: null },
    export: {
        scale: 1,
        frameCount: 5,
        columns: 3,
        margin: 2,
        startPhase: 0,
        endPhase: 1,
        direction: 'forward',
        framesPerSecond: 10,
        ...overrides,
    },
    effects: [],
})

const request = (overrides: Partial<SceneRecipeV3['export']> = {}): RenderRequest => ({
    id: 'packaging-test',
    recipe: recipe(overrides),
    format: 'png-sequence',
    includeMetadata: true,
    includeLayers: false,
})

const bytes = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer())

const sliceFromMetadata = (json: string) => {
    const metadata = JSON.parse(json) as SpritesheetMetadataV2
    const { count, columns, margin } = metadata.grid
    const { width, height } = metadata.frame
    return Array.from({ length: count }, (_, index) => ({
        index,
        x: margin + (index % columns) * (width + margin),
        y: margin + Math.floor(index / columns) * (height + margin),
        width,
        height,
        phase: metadata.phases.first + index * metadata.phases.step,
    }))
}

describe('export packaging', () => {
    it('converts body-local light coordinates at the shader boundary', () => {
        expect(bodyLocalToLightUv([0, 0])).toEqual([0.5, 0.5])
        expect(bodyLocalToLightUv([-0.11, -0.11])).toEqual([0.39, 0.39])
        expect(lightUvToBodyLocal([0.39, 0.39])).toEqual([-0.10999999999999999, -0.10999999999999999])
    })

    it('repeats the planet loop until a slow ring moves a whole step, only when the export closes one way', () => {
        const slow = (edits: Partial<SceneRecipeV3['export']>, speed = 0.01, style: StyleId = 'braid') => {
            const source = request({ frameCount: 6, direction: 'forward', ...edits })
            const rings = [{ ...standingRing(), style, speed }]
            return { ...source, recipe: { ...source.recipe, celestialType: 'gasGiant1' as const, knobs: { ...DEFAULT_KNOBS, rings } } }
        }
        const phases = playbackPhases(slow({}))
        expect(phases).toHaveLength(6 * 16)
        phases.forEach((phase, index) => { expect(phase).toBeCloseTo(index / 6, 9) })
        playbackPhases(slow({ direction: 'reverse' })).forEach((phase, index) => { expect(phase).toBeCloseTo(1 - index / 6, 9) })
        expect(ringLoops(slow({ direction: 'ping-pong' }).recipe)).toBe(16)
        for (const edits of [{ direction: 'ping-pong' }, { endPhase: 0.5 }] as const) expect(playbackPhases(slow(edits))).toHaveLength(6)
        for (const speed of [0, 0.4, MATCH_PLANET_SPEED]) for (const style of STYLE_IDS) expect(playedLoops(slow({}, speed, style).recipe)).toBe(1)
        expect(playedLoops(slow({ frameCount: 1000 }).recipe)).toBe(4)
        const ice = { ...standingRing(), style: 'ice' as const, distance: 0, width: 3, scale: 1, speed: 0.06 }
        expect(loopsToMove(ice, 128)).toBeGreaterThan(1)
    })

    it('samples forward, reverse, and ping-pong playback with the requested frame count', () => {
        expect(playbackPhases(request({ direction: 'forward' }))).toHaveLength(5)
        expect(playbackPhases(request({ direction: 'reverse' }))).toHaveLength(5)
        expect(playbackPhases(request({ direction: 'ping-pong', frameCount: 6 }))).toHaveLength(6)
        expect(playbackPhases(request({ direction: 'forward' }))).toEqual([0, 0.2, 0.4, 0.6, 0.8])
        playbackPhases(request({ direction: 'reverse' })).forEach((phase, index) => {
            expect(phase).toBeCloseTo([1, 0.8, 0.6, 0.4, 0.2][index]!, 12)
        })
        expect(animationPlan(request({ direction: 'ping-pong', frameCount: 6 }), 8, 6).phases).toEqual([0, 1 / 3, 2 / 3, 1])
        expect(playbackPhases(request({ direction: 'forward', counterclockwise: true }))).toEqual(playbackPhases(request({ direction: 'reverse' })))
        expect(playbackPhases(request({ direction: 'reverse', counterclockwise: true }))).toEqual(playbackPhases(request({ direction: 'forward' })))
        animationPlan(request({ direction: 'ping-pong', frameCount: 6, counterclockwise: true }), 8, 6).phases.forEach((phase, index) => {
            expect(phase).toBeCloseTo([1, 2 / 3, 1 / 3, 0][index]!, 12)
        })
    })

    it('samples each ping-pong turnaround endpoint exactly once', () => {
        const phases = playbackPhases(request({ direction: 'ping-pong', frameCount: 6 }))
        expect(phases.filter(phase => phase === 0)).toHaveLength(1)
        expect(phases.filter(phase => phase === 1)).toHaveLength(1)
    })

    it('lets a consumer slice the v2 spritesheet from its metadata alone', () => {
        for (const overrides of [
            { direction: 'ping-pong', frameCount: 6, columns: 2, margin: 1 },
            { direction: 'forward', frameCount: 5, columns: 3, margin: 2 },
            { direction: 'reverse', frameCount: 7, columns: 4, margin: 0, startPhase: 0.25, endPhase: 0.75 },
        ] as const) {
            const exportRequest = request(overrides)
            const plan = animationPlan(exportRequest, 8, 6)
            const metadata = spritesheetMetadata(exportRequest, plan)
            const grid = createSpritesheetGrid(plan.phases.length, overrides.columns, 8, 6, overrides.margin)
            const slices = sliceFromMetadata(JSON.stringify(metadata))

            expect(metadata.schema).toBe('pixelplanetsplus-spritesheet@2')
            expect(metadata.image).toEqual({ width: grid.width, height: grid.height })
            expect(slices.map(({ phase: _phase, ...rect }) => rect)).toEqual(grid.frames)
            slices.forEach((slice, index) => { expect(slice.phase).toBeCloseTo(plan.phases[index]!, 12) })
            expect(slices.every(slice => slice.x + slice.width <= metadata.image.width && slice.y + slice.height <= metadata.image.height)).toBe(true)
        }
    })

    it('keeps v2 spritesheet metadata compact and states playback order only when it is not identity', () => {
        const sheetMetadata = (overrides: Partial<SceneRecipeV3['export']>, size = 8) =>
            spritesheetMetadata(request(overrides), animationPlan(request(overrides), size, size))
        const pingPong = sheetMetadata({ direction: 'ping-pong', frameCount: 6, columns: 2, margin: 1, framesPerSecond: 10 })
        expect(pingPong.playback.order).toEqual([0, 1, 2, 3, 2, 1])
        expect(pingPong.playback.frameDurationMilliseconds).toBe(100)
        expect(sheetMetadata({ frameCount: 5, columns: 3 }).playback.order).toBeUndefined()
        const large = sheetMetadata({ frameCount: 64, columns: 8 }, 400)
        expect(JSON.stringify(large).length).toBeLessThan(700)
    })

    it.each(['forward', 'reverse', 'ping-pong'] as const)('derives %s playback order structurally when start equals end', direction => {
        const still = request({ direction, frameCount: 6, startPhase: 0.4, endPhase: 0.4 })
        const plan = animationPlan(still, 8, 6)
        const metadata = spritesheetMetadata(still, plan)
        expect(plan.order).toEqual(direction === 'ping-pong' ? [0, 1, 2, 3, 2, 1] : [0, 1, 2, 3, 4, 5])
        expect(metadata.phases).toEqual({ first: 0.4, step: 0 })
        if (direction === 'ping-pong') {
            expect(metadata.grid.count).toBe(4)
            expect(metadata.playback.order).toEqual([0, 1, 2, 3, 2, 1])
        } else {
            expect(metadata.grid.count).toBe(6)
            expect(metadata.playback).not.toHaveProperty('order')
        }
    })

    it('describes the v2 sequence by filename pattern and phase range', () => {
        const exportRequest = request({ direction: 'reverse', frameCount: 4 })
        const phases = playbackPhases(exportRequest)
        const metadata: SequenceMetadataV2 = sequenceMetadata(exportRequest, 8, 6, phases)

        expect(metadata.schema).toBe('pixelplanetsplus-sequence@2')
        expect(metadata.files.count).toBe(4)
        const names = Array.from({ length: metadata.files.count }, (_, index) =>
            `${metadata.files.prefix}${String(index + 1).padStart(metadata.files.digits, '0')}.png`)
        expect(names).toEqual(phases.map((_, index) => sequenceFrameFilename(exportRequest.recipe, index)))
        const range = metadata.phases as { first: number, step: number }
        phases.forEach((phase, index) => { expect(range.first + index * range.step).toBeCloseTo(phase, 12) })

        const pingPong = playbackPhases(request({ direction: 'ping-pong', frameCount: 6 }))
        expect(sequenceMetadata(request({ direction: 'ping-pong', frameCount: 6 }), 8, 6, pingPong).phases).toEqual(pingPong)
    })

    it('gives every export format its own deterministic filename', () => {
        const recipe = { celestialType: 'lavaWorld', seed: 149804 } as const
        const formats: ExportFormat[] = ['png', 'gif', 'scene-package', 'spritesheet', 'png-sequence']
        expect(formats.map(format => exportFilename(recipe, format))).toEqual([
            'lava-149804.png', 'lava-149804.gif', 'lava-149804-scene.zip', 'lava-149804-spritesheet.zip', 'lava-149804-frames.zip',
        ])
        expect(exportFilename(recipe, 'spritesheet', false)).toBe('lava-149804-spritesheet.png')
        expect(sequenceFrameFilename(recipe, 0)).toBe('lava-149804-frames-0001.png')
        expect(new Set(formats.map(format => exportFilename(recipe, format))).size).toBe(formats.length)
    })

    it('stores ZIP entries uncompressed, round-trips them, and produces deterministic bytes', async () => {
        const entries = [
            { name: 'scene.json', data: new TextEncoder().encode('{"seed":7}\n') },
            { name: 'frames/0001.png', data: new Uint8Array(200_000).map((_, index) => index % 7) },
        ]
        const first = await bytes(storeZip(entries))
        const second = await bytes(storeZip(entries))

        expect(unzipSync(first)).toEqual(Object.fromEntries(entries.map(({ name, data }) => [name, data])))
        expect(second).toEqual(first)
        // Local file headers start PK\3\4 and hold the compression method at offset 8; 0 is stored.
        const view = new DataView(first.buffer, first.byteOffset, first.byteLength)
        const methods: number[] = []
        for (let offset = 0; offset + 30 <= first.length; offset += 1) {
            if (view.getUint32(offset, true) === 0x04034b50) methods.push(view.getUint16(offset + 8, true))
        }
        expect(methods).toEqual([0, 0])
        expect(first.length).toBeGreaterThan(200_000)
        expect(() => storeZip(entries, AbortSignal.abort())).toThrow()
    })

    it('writes the same ZIP bytes in every time zone', async () => {
        const entries = [{ name: 'a.json', data: new Uint8Array([1, 2, 3]) }]
        const zone = process.env.TZ
        try {
            process.env.TZ = 'UTC'
            const utc = await bytes(storeZip(entries))
            process.env.TZ = 'America/New_York'
            expect(await bytes(storeZip(entries))).toEqual(utc)
        } finally {
            if (zone === undefined) delete process.env.TZ
            else process.env.TZ = zone
        }
    })

    it('keeps GIF index 0 clear and decides transparency by alpha alone, past the exact-color cap', () => {
        const pixels = HISTOGRAM_SIZE * 2
        const rgba = new Uint8ClampedArray((pixels + 4) * 4)
        for (let bucket = 0; bucket < HISTOGRAM_SIZE; bucket += 1) {
            const color = [(bucket >> 8) * 17, ((bucket >> 4) & 15) * 17, (bucket & 15) * 17]
            rgba.set([...color, 255], bucket * 4)
            rgba.set([...color.map((channel) => channel ^ 8), 255], (HISTOGRAM_SIZE + bucket) * 4)
        }
        rgba.set([255, 255, 255, 1, 255, 255, 255, 127, 0, 0, 0, 128, 0, 0, 0, 254], pixels * 4)
        const counts = createGifColorCounts(pixels + 4, true)
        countGifColors(counts, rgba)
        expect(counts.exact).toBeNull()
        const table = buildGifPalette(counts)
        expect(table.palette.length).toBeLessThanOrEqual(256)
        expect(table.palette[0]).toEqual([0, 0, 0])
        const indexed = indexGifFrame(rgba, table)
        expect(Array.from(indexed.subarray(pixels, pixels + 2))).toEqual([0, 0])
        for (const index of indexed.subarray(pixels + 2)) {
            expect(index).toBeGreaterThan(0)
            expect(Math.max(...table.palette[index]!)).toBeLessThan(64)
        }
        expect(indexed.subarray(0, pixels).every((index) => index > 0)).toBe(true)

        const opaque = createGifColorCounts(pixels + 4, false)
        countGifColors(opaque, rgba)
        expect(buildGifPalette(opaque).palette).toHaveLength(256)
    })

    it('keeps every GIF color exact when the animation fits the palette, even two in one 5-6-5 cell', () => {
        // #8f4d57 and #8e4c56 share a 5-6-5 cell; the last pixel is clear.
        const colors = [[0x8f, 0x4d, 0x57], [0x8e, 0x4c, 0x56], [0x52, 0x33, 0x3f], [0x0f, 0x0f, 0x1f], [0xf0, 0xf0, 0xf0]]
        const rgba = new Uint8ClampedArray([...colors.flatMap((color) => [...color, 255]), 0x8f, 0x4d, 0x57, 0])
        const counts = createGifColorCounts(3, true)
        countGifColors(counts, rgba)
        const table = buildGifPalette(counts)
        const indexed = indexGifFrame(rgba, table)
        expect(Array.from(indexed.subarray(0, colors.length), (index) => table.palette[index])).toEqual(colors)
        expect(indexed[colors.length]).toBe(0)
    })

    it('builds a GIF palette for an animation with no opaque pixel at all', () => {
        const clear = new Uint8ClampedArray(16 * 4)
        const counts = createGifColorCounts(4, true)
        countGifColors(counts, clear)
        const table = buildGifPalette(counts)
        expect(table.palette).toHaveLength(2)
        expect(Array.from(indexGifFrame(clear, table))).toEqual(Array(16).fill(0))
    })

    it('keeps star rasters deterministic, appends density, and changes with seed', async () => {
        const side = 256
        const band = 64
        const sprite = { width: 1, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) }
        const frames = new Map<string, { image: typeof sprite, brightImage: typeof sprite }>()
        for (const special of [0, 1]) {
            for (let frame = 0; frame < (special ? 6 : 9); frame += 1) {
                for (const color of ['#ffef9e', '#ffffff']) frames.set(`${special}:${frame}:${color}`, { image: sprite, brightImage: sprite })
            }
        }
        const stars = { seed: 17, density: 0.1, brightness: 1, starScale: 1, specialStarMix: 0.2 }
        const backdrop = { base: { kind: 'transparent' }, stars } as const
        const denser = { ...backdrop, stars: { ...stars, density: 0.2 } }
        const changed = { ...backdrop, stars: { ...stars, seed: 18 } }
        const low = (await createBackdropRasterizer(backdrop, side, side, frames)).renderBand(0, side)
        const high = (await createBackdropRasterizer(denser, side, side, frames)).renderBand(0, side)
        const other = (await createBackdropRasterizer(changed, side, side, frames)).renderBand(0, side)
        const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => {
            if (left.length !== right.length) return false
            for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false
            return true
        }
        const starPixels = (raster: Uint8ClampedArray): number => {
            let count = 0
            for (let offset = 3; offset < raster.length; offset += 4) if (raster[offset]! > 0) count += 1
            return count
        }
        const keepsStarPixels = (raster: Uint8ClampedArray, base: Uint8ClampedArray): boolean => {
            for (let offset = 3; offset < base.length; offset += 4) if (base[offset]! > 0 && raster[offset] === 0) return false
            return true
        }
        const fullyOpaque = (raster: Uint8ClampedArray): boolean => {
            for (let offset = 3; offset < raster.length; offset += 4) if (raster[offset] !== 255) return false
            return true
        }

        expect(sameBytes((await createBackdropRasterizer(backdrop, side, side, frames)).renderBand(0, side), low)).toBe(true)
        const streamed = await createBackdropRasterizer(backdrop, side, side, frames, undefined, true)
        for (let y = 0; y < side; y += band) {
            expect(sameBytes(streamed.renderBand(y, band), low.subarray(y * side * 4, (y + band) * side * 4))).toBe(true)
        }
        expect(starPixels(low)).toBeGreaterThan(0)
        expect(starPixels(high)).toBeGreaterThan(starPixels(low))
        expect(keepsStarPixels(high, low)).toBe(true)
        expect(sameBytes(other, low)).toBe(false)

        const matte = { base: { kind: 'solid', color: '#102030' }, stars: null } as const
        const bare = (await createBackdropRasterizer(matte, side, side, frames)).renderBand(0, side)
        const starry = (await createBackdropRasterizer({ ...matte, stars }, side, side, frames)).renderBand(0, side)
        expect(fullyOpaque(starry)).toBe(true)
        expect([bare[0], bare[1], bare[2], bare[3]]).toEqual([16, 32, 48, 255])
        expect(sameBytes(starry, bare)).toBe(false)
    })
})
