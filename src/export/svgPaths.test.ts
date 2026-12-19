import { describe, expect, it } from 'vitest'
import { commonGrid, createRectBuilder, writeSvg, type RectSet } from './svgPaths'

const RED = [200, 30, 40, 255]
const BLUE = [17, 34, 51, 255]
const HAZE = [120, 200, 255, 100]
const NONE = [9, 9, 9, 0]

const image = (rows: readonly (readonly number[])[][]): { width: number, height: number, pixels: Uint8ClampedArray } => {
    const height = rows.length
    const width = rows[0]!.length
    return { width, height, pixels: new Uint8ClampedArray(rows.flat(2)) }
}

const text = (set: RectSet, title: string): string => new TextDecoder().decode(writeSvg(set, title).bytes!)

const build = ({ width, height, pixels }: ReturnType<typeof image>, bandRows = 2, maxBytes?: number): RectSet => {
    const builder = createRectBuilder(width, height, maxBytes)
    for (let y = 0; y < height; y += bandRows) {
        const count = Math.min(bandRows, height - y)
        builder.addRows(pixels.slice(y * width * 4, (y + count) * width * 4), count)
    }
    return builder.finish()
}

const rasterize = (svg: string): { width: number, height: number, pixels: Uint8ClampedArray } => {
    const [, width, height, boxWidth] = /width="(\d+)" height="(\d+)" viewBox="0 0 (\d+) \d+"/.exec(svg)!.map(Number)
    const unit = width! / boxWidth!
    const pixels = new Uint8ClampedArray(width! * height! * 4)
    for (const [, attributes, d] of svg.matchAll(/<path ([^d]*)d="([^"]*)"/g)) {
        const color = /fill="#([0-9a-f]+)"/.exec(attributes!)![1]!
        const full = color.length === 3 ? [...color].map((digit) => digit + digit).join('') : color
        const opacity = /fill-opacity="([.\d]+)"/.exec(attributes!)?.[1]
        const rgba = [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)).concat(opacity ? Math.round(Number(opacity) * 255) : 255)
        let startX = 0
        let startY = 0
        let x = 0
        let y = 0
        let minX = 0
        let maxX = 0
        let maxY = 0
        for (const [, command, args] of d!.matchAll(/([MmhvHz])([^MmhvHz]*)/g)) {
            const numbers = args!.match(/-?\d+/g)?.map(Number) ?? []
            if (command === 'M' || command === 'm') {
                ;[startX, startY] = command === 'M' ? numbers : [startX + numbers[0]!, startY + numbers[1]!]
                ;[x, y, minX, maxX, maxY] = [startX, startY, startX, startX, startY]
            } else if (command === 'h') x += numbers[0]!
            else if (command === 'H') x = numbers[0]!
            else if (command === 'v') y += numbers[0]!
            else {
                expect([x, y]).toEqual([startX, maxY])
                for (let row = startY * unit; row < maxY * unit; row += 1) {
                    for (let column = minX * unit; column < maxX * unit; column += 1) pixels.set(rgba, (row * width! + column) * 4)
                }
            }
            minX = Math.min(minX, x)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
        }
    }
    return { width: width!, height: height!, pixels }
}

describe('SVG rectangles', () => {
    const source = image([
        [NONE, RED, RED, RED, BLUE, NONE],
        [NONE, RED, RED, RED, BLUE, HAZE],
        [BLUE, RED, RED, NONE, BLUE, HAZE],
        [BLUE, BLUE, BLUE, BLUE, BLUE, NONE],
        [HAZE, HAZE, NONE, NONE, NONE, NONE],
    ])

    it('merges runs across rows and bands, one rectangle list per color', () => {
        const set = build(source)
        const byColor = Object.fromEntries(set.groups.map(({ rgba, rects }) => [rgba.join(), Array.from(rects)]))
        expect(byColor[RED.join()]).toEqual([1, 0, 3, 2, 1, 2, 2, 1])
        expect(byColor[BLUE.join()]).toEqual([0, 2, 1, 1, 4, 0, 1, 3, 0, 3, 5, 1])
        expect(byColor[HAZE.join()]).toEqual([5, 1, 1, 2, 0, 4, 2, 1])
        expect(set.rectCount).toBe(7)
        expect(set.groups.some(({ rgba }) => rgba[3] === 0)).toBe(false)
    })

    it('writes paths that rasterize back to the same pixels, alpha included', () => {
        const svg = text(build(source, 3), 'Archipelago World, seed 7')
        expect(svg).toContain('shape-rendering="crispEdges"')
        expect(svg).toContain('<title>Archipelago World, seed 7</title>')
        expect(svg).toContain('fill="#123"')
        expect(svg).toMatch(/fill="#78c8ff" fill-opacity="\.393"/)
        expect(svg).not.toMatch(/<style|<script|href=|<image/)
        const back = rasterize(svg)
        const expected = new Uint8ClampedArray(source.pixels)
        for (let at = 3; at < expected.length; at += 4) if (expected[at] === 0) expected.fill(0, at - 3, at + 1)
        expect(back.pixels).toEqual(expected)
    })

    it('writes the viewBox in art pixels when everything sits on the zoom grid', () => {
        const zoom = 4
        const width = source.width * zoom
        const height = source.height * zoom
        const pixels = new Uint8ClampedArray(width * height * 4)
        for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) {
                const from = (Math.floor(y / zoom) * source.width + Math.floor(x / zoom)) * 4
                pixels.set(source.pixels.subarray(from, from + 4), (y * width + x) * 4)
            }
        }
        const set = build({ width, height, pixels }, 7)
        expect(commonGrid(set)).toBe(zoom)
        const svg = text(set, 't')
        expect(svg).toContain('width="24" height="20" viewBox="0 0 6 5"')
        for (let at = 3; at < pixels.length; at += 4) if (pixels[at] === 0) pixels.fill(0, at - 3, at + 1)
        expect(rasterize(svg).pixels).toEqual(pixels)
    })

    it('measures the exact file, and refuses only past the limit', () => {
        const set = build(source)
        const title = 'Ringed Gas Giant, seed 12345'
        const { size, bytes } = writeSvg(set, title)
        expect(size).toBe(bytes!.length)
        expect(set.minimumBytes).toBeLessThanOrEqual(size)
        expect(writeSvg(set, title, size).bytes).toEqual(bytes)
        expect(writeSvg(set, title, size - 1)).toEqual({ size, bytes: null })
        expect(build(source, 2, set.minimumBytes).refused).toBe(false)
        const refused = build(source, 2, set.minimumBytes - 1)
        expect(refused.refused).toBe(true)
        expect(refused.groups).toEqual([])
        expect(() => writeSvg(refused, '')).toThrow()
    })

    it('stops reading bands once the limit is proven passed', () => {
        const builder = createRectBuilder(source.width, source.height, 60)
        expect(builder.addRows(source.pixels.slice(0, source.width * 8), 2)).toBe(false)
        expect(builder.addRows(source.pixels.slice(source.width * 8, source.width * 16), 2)).toBe(false)
        expect(builder.finish().refused).toBe(true)
    })
})
