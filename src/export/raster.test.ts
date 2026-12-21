import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction

import { placeOnSheet, upscaleFrame } from './animated'
import { blendOver, composeBand, paintBodyBand, placeRenderedBody } from './raster'
import { createBackdropRasterizer, type BackdropRasterizer } from './backdrop'
import { applyChromaticAberration, withChromaticAberration } from './effects'
import { placeBody } from './layout'
import { exportTileSide, stitchTileRow, tiledAlphaBounds, tileStep, type TileRenderer } from './tiles'
import type { SceneRecipeV3 } from './types'

const recipe: SceneRecipeV3 = {
    schema: 'pixelplanetsplus-scene@3',
    celestialType: 'terranWet',
    canvas: { width: 16, height: 16 },
    body: { center: [0.5, 0.5], phase: 0, rotation: 0, light: null },
    seed: 3,
    pixels: 8,
    palette: [],
    layers: [],
    dither: true,
    backdrop: { base: { kind: 'transparent' }, stars: null },
    export: { scale: 2, frameCount: 1, columns: 1, margin: 0, startPhase: 0, endPhase: 1, direction: 'forward', framesPerSecond: 12 },
    effects: [],
}

const backdrop: BackdropRasterizer = {
    renderBand: (startY, rowCount) => {
        const band = new Uint8ClampedArray(recipe.canvas.width * rowCount * 4)
        for (let index = 0; index < band.length; index += 1) {
            const y = startY + Math.floor(index / (recipe.canvas.width * 4))
            band[index] = (index * 37 + y * 101) % 256
        }
        return band
    },
}

const body = {
    width: 8,
    height: 8,
    pixels: Uint8ClampedArray.from({ length: 8 * 8 * 4 }, (_, index) => (index * 53 + 17) % 256),
}

const straightOver = (top: ArrayLike<number>, bottom: ArrayLike<number>, offset: number): number[] => {
    const sourceAlpha = top[offset + 3]! / 255
    const targetAlpha = bottom[offset + 3]! / 255
    const alpha = sourceAlpha + targetAlpha * (1 - sourceAlpha)
    const rgb = [0, 1, 2].map((channel) => alpha === 0 ? 0
        : (top[offset + channel]! * sourceAlpha + bottom[offset + channel]! * targetAlpha * (1 - sourceAlpha)) / alpha)
    return [...rgb, alpha * 255]
}

describe('export compositing', () => {
    it('matches a single frame across a 2×2 tile grid with padding, alpha placement, and a channel shift', async () => {
        const side = 29
        const tileSide = exportTileSide(33)
        const sample = (x: number, y: number): number[] => [
            (x % 8) * 31, (y % 8) * 29, (x + y) * 7,
            x === 0 || y === 0 ? 0 : (x + y) % 2 ? 140 : 255,
        ]
        const render = (x: number, y: number, size: number) => ({
            width: size, height: size,
            pixels: Uint8ClampedArray.from({ length: size * size * 4 }, (_, i) => {
                const pixel = Math.floor(i / 4)
                return sample(x + pixel % size, y + Math.floor(pixel / size))[i % 4]!
            }),
        })
        const tile: TileRenderer = async ({ x, y, apron }) => render(x - apron, y - apron, tileSide)
        const still: SceneRecipeV3 = {
            ...recipe,
            canvas: { width: 500, height: 60 },
            effects: withChromaticAberration([], true),
            backdrop: { base: { kind: 'gradient', phase: 0.25 }, stars: null },
        }
        const full = render(0, 0, side)
        const wholeBackdrop = await createBackdropRasterizer(still.backdrop, 500, 60)
        const streamedBackdrop = await createBackdropRasterizer(still.backdrop, 500, 60, undefined, undefined, true)
        const art = await tiledAlphaBounds(side, tileSide, tile)
        const placement = placeBody(still.body.center, 500, 60, side, 2, art)
        expect(placement).toEqual(placeRenderedBody(still, full))
        const firstRow = await stitchTileRow(side, tileSide, 0, tile)
        const visited: number[] = []
        const clippedRow = await stitchTileRow(side, tileSide, 0, (part) => {
            visited.push(part.x)
            return tile(part)
        }, 0, tileStep(tileSide))
        expect(visited).toEqual([0])
        expect(clippedRow.pixels.slice(0, tileStep(tileSide) * 4)).toEqual(firstRow.pixels.slice(0, tileStep(tileSide) * 4))
        const lastRow = await stitchTileRow(side, tileSide, tileStep(tileSide), tile)
        for (const [startY, rows] of [[0, 31], [31, 29]] as const) {
            const band = streamedBackdrop.renderBand(startY, rows)
            paintBodyBand(band, 500, firstRow, startY, rows, placement, false, 0, side)
            paintBodyBand(band, 500, lastRow, startY, rows, placement, false, tileStep(tileSide), side)
            applyChromaticAberration(band, 500, rows, 1)
            expect(band).toEqual(composeBand(still, full, startY, rows, 'composite', wholeBackdrop))
        }
    })

    it('builds animated frames that match the still composite and places them on a sheet', () => {
        const still = composeBand(recipe, body, 0, 16, 'composite', backdrop, { left: 0, top: 0, size: 16, art: { x: 0, y: 0, width: 8, height: 8 } })
        const cell = upscaleFrame(body, 2, backdrop.renderBand(0, 16))
        expect(cell).toEqual(still)

        const sheet = new Uint8ClampedArray(36 * 18 * 4)
        for (const x of [1, 19]) placeOnSheet(sheet, 36, cell, { x, y: 1, width: 16, height: 16 })
        const region = (left: number): number[] => Array.from({ length: 16 }, (_, y) => Array.from(sheet.subarray(((y + 1) * 36 + left) * 4, ((y + 1) * 36 + left + 16) * 4))).flat()
        expect(region(1)).toEqual(Array.from(still))
        expect(region(19)).toEqual(Array.from(still))
        expect(sheet[3]).toBe(0)
    })

    it('blends in display-encoded space the way the browser stacks the live canvases', () => {
        // Half-transparent white over opaque black: 128 on screen, 188 in linear light.
        const target = new Uint8ClampedArray([0, 0, 0, 255])
        blendOver(target, 0, [255, 255, 255, 128], 0)
        expect(Array.from(target)).toEqual([128, 128, 128, 255])
    })

    it('leaves the target alone under a fully transparent texel and replaces it under an opaque one', () => {
        const target = new Uint8ClampedArray([10, 20, 30, 40])
        blendOver(target, 0, [200, 200, 200, 0], 0)
        expect(Array.from(target)).toEqual([10, 20, 30, 40])
        blendOver(target, 0, [1, 2, 3, 255], 0)
        expect(Array.from(target)).toEqual([1, 2, 3, 255])
    })

    it('recombines the Scene Package passes into its composite within one 8-bit step', () => {
        const rows = recipe.canvas.height
        const composite = composeBand(recipe, body, 0, rows, 'composite', backdrop)
        const bodyPass = composeBand(recipe, body, 0, rows, 'body', null)
        const background = composeBand(recipe, null, 0, rows, 'background', backdrop)
        let worst = 0
        for (let offset = 0; offset < composite.length; offset += 4) {
            const recombined = straightOver(bodyPass, background, offset)
            // Color is meaningless where the composite is fully transparent.
            const channels = composite[offset + 3] === 0 ? [3] : [0, 1, 2, 3]
            for (const channel of channels) worst = Math.max(worst, Math.abs(recombined[channel]! - composite[offset + channel]!))
        }
        expect(worst).toBeLessThanOrEqual(1)
    })
})
