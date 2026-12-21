import { describe, expect, it } from 'vitest'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import { bodyFrameCells, stageShare } from './layout'
import { openingCanvas, openingZoom } from './openingZoom'

const CANVASES = [[1920, 1080], [1920, 1187], [1920, 1920], [886, 1920], [1920, 400]] as const

describe('opening zoom', () => {
    it.each(Object.keys(PLANETS) as PlanetTypeId[])('keeps the whole of %s on the canvas, near its size on the stage', (type) => {
        for (const [width, height] of CANVASES) {
            for (const pixels of [12, 32, 64, 100, 128, 180, 256, 512, 1024]) {
                const zoom = openingZoom(type, pixels, { width, height })
                const side = bodyFrameCells(PLANETS[type], pixels) * zoom
                const where = `${pixels} px at ${zoom}× on ${width}×${height}`
                if (zoom > 1) expect(side, where).toBeLessThanOrEqual(Math.min(width, height))
                const shown = pixels * zoom / (stageShare(PLANETS[type], width / height, undefined, pixels) * height)
                if (zoom > 1) expect(shown, where).toBeLessThan(1.5)
                if (side * 2 <= Math.min(width, height)) expect(shown, where).toBeGreaterThan(0.66)
            }
        }
    })

    it('grows an automatic canvas until the 1× frame fits, up to the export ceiling', () => {
        const view = { width: 1920, height: 1080 }
        expect(openingCanvas('islands', 100, view)).toBe(view)
        const grown = openingCanvas('islands', 2048, view)
        expect(Math.min(grown.width, grown.height)).toBeGreaterThanOrEqual(bodyFrameCells(PLANETS.islands, 2048))
        expect(grown.width / grown.height).toBeCloseTo(16 / 9, 2)
        expect(openingZoom('islands', 2048, grown)).toBe(1)
        const capped = openingCanvas('legacyRingedGasGiant', 2048, view)
        expect(capped.width).toBe(8192)
        expect(capped.width / capped.height).toBeCloseTo(16 / 9, 2)
    })

    it('works the automatic zoom out again for a new canvas', () => {
        expect(openingZoom('islands', 100, { width: 3840, height: 2160 })).toBeGreaterThan(openingZoom('islands', 100, { width: 1920, height: 1080 }))
        expect(bodyFrameCells(PLANETS.islands, 400) * openingZoom('islands', 400, { width: 3840, height: 2160 })).toBeLessThanOrEqual(2160)
    })
})
