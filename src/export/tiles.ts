import { alphaBounds, type ArtBox } from './layout'
import type { ExportFrame } from './runtime'

const DITHER_PERIOD = 8

export interface FrameTile {
    x: number
    y: number
    width: number
    height: number
    apron: number
}

export type TileRenderer = (tile: FrameTile) => Promise<ExportFrame>

export const exportTileSide = (textureLimit: number): number =>
    textureLimit >= DITHER_PERIOD ? Math.floor(Math.min(textureLimit, 512) / DITHER_PERIOD) * DITHER_PERIOD : 0

const apronOf = (tileSide: number): number => tileSide >= 3 * DITHER_PERIOD ? DITHER_PERIOD : 0

// Whole dither periods on both sides also keep GPU derivative quads aligned.
export const tileStep = (tileSide: number): number => tileSide - 2 * apronOf(tileSide)

function* tilesInRow(frameSide: number, tileSide: number, y: number): Generator<FrameTile> {
    const step = tileStep(tileSide)
    const height = Math.min(step, frameSide - y)
    for (let x = 0; x < frameSide; x += step) {
        yield { x, y, width: Math.min(step, frameSide - x), height, apron: apronOf(tileSide) }
    }
}

export async function tiledAlphaBounds(
    frameSide: number, tileSide: number, render: TileRenderer, onTile?: () => void,
): Promise<ArtBox | null> {
    let left = frameSide
    let top = frameSide
    let right = 0
    let bottom = 0
    for (let y = 0; y < frameSide; y += tileStep(tileSide)) {
        for (const tile of tilesInRow(frameSide, tileSide, y)) {
            const frame = await render(tile)
            const start = tile.apron * (frame.width + 1) * 4
            const art = alphaBounds(frame.pixels.subarray(start), tile.width, tile.height, frame.width)
            if (art) {
                left = Math.min(left, tile.x + art.x)
                top = Math.min(top, tile.y + art.y)
                right = Math.max(right, tile.x + art.x + art.width)
                bottom = Math.max(bottom, tile.y + art.y + art.height)
            }
            onTile?.()
        }
    }
    return right > left ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

export async function stitchTileRow(
    frameSide: number, tileSide: number, y: number, render: TileRenderer, left = 0, right = frameSide,
): Promise<ExportFrame> {
    const height = Math.min(tileStep(tileSide), frameSide - y)
    const pixels = new Uint8ClampedArray(frameSide * height * 4)
    for (const tile of tilesInRow(frameSide, tileSide, y)) {
        if (tile.x >= right || tile.x + tile.width <= left) continue
        const frame = await render(tile)
        for (let row = 0; row < height; row += 1) {
            const source = ((row + tile.apron) * frame.width + tile.apron) * 4
            pixels.set(frame.pixels.subarray(source, source + tile.width * 4), (row * frameSide + tile.x) * 4)
        }
    }
    return { width: frameSide, height, pixels }
}
