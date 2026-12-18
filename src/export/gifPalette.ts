import { applyPalette, quantize, type GifPalette } from 'gifenc'

export const HISTOGRAM_SIZE = 16 * 16 * 16
// GIF transparency is one bit: lower alpha is clear, the rest is solid.
export const ALPHA_CUTOFF = 128
const SAMPLES_PER_FRAME = 16_384
export const EXACT_COLOR_CAP = 4096

export interface GifColorCounts {
    readonly width: number
    readonly transparent: boolean
    // Keyed by 0xBBGGRR; null past EXACT_COLOR_CAP colors
    exact: Map<number, number> | null
    readonly histogram: Uint32Array
}

export interface GifColorTable {
    readonly palette: GifPalette
    readonly transparent: boolean
    // 0xBBGGRR to palette index; null when frames index through gifenc's 5-6-5 cache
    readonly indices: Map<number, number> | null
}

export const createGifColorCounts = (width: number, transparent: boolean): GifColorCounts =>
    ({ width, transparent, exact: new Map(), histogram: new Uint32Array(HISTOGRAM_SIZE) })

const greatestCommonDivisor = (a: number, b: number): number => {
    while (b !== 0) [a, b] = [b, a % b]
    return a
}

const texelsOf = (rgba: Uint8ClampedArray): Uint32Array => new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4)

const sampleHistogram = ({ histogram, width, transparent }: GifColorCounts, rgba: Uint8ClampedArray): void => {
    const pixelCount = rgba.length / 4
    if (pixelCount === 0) return
    let stride = Math.max(1, Math.floor(pixelCount / Math.min(pixelCount, SAMPLES_PER_FRAME)))
    // A stride sharing a factor with the width revisits the same few columns on every row.
    while (width > 1 && stride > 1 && greatestCommonDivisor(stride, width) !== 1) stride += 1
    for (let pixel = 0; pixel < pixelCount; pixel += stride) {
        const input = pixel * 4
        if (transparent && rgba[input + 3]! < ALPHA_CUTOFF) continue
        histogram[(rgba[input]! >> 4) << 8 | (rgba[input + 1]! >> 4) << 4 | (rgba[input + 2]! >> 4)]! += 1
    }
}

/* False once the map passes EXACT_COLOR_CAP colors. */
const countExact = (exact: Map<number, number>, texels: Uint32Array, transparent: boolean): boolean => {
    let key = -1
    let run = 0
    for (let pixel = 0; pixel <= texels.length; pixel += 1) {
        let next = -1
        if (pixel < texels.length) {
            const texel = texels[pixel]!
            next = transparent && texel >>> 24 < ALPHA_CUTOFF ? -1 : texel & 0xffffff
        }
        if (next === key) {
            run += 1
            continue
        }
        if (key >= 0) {
            exact.set(key, (exact.get(key) ?? 0) + run)
            if (exact.size > EXACT_COLOR_CAP) return false
        }
        key = next
        run = 1
    }
    return true
}

/* Every pixel counts toward the exact colors, because a sample cannot prove the animation fits the palette. */
export const countGifColors = (counts: GifColorCounts, rgba: Uint8ClampedArray): void => {
    sampleHistogram(counts, rgba)
    if (counts.exact && !countExact(counts.exact, texelsOf(rgba), counts.transparent)) counts.exact = null
}

const unpack = (key: number): number[] => [key & 255, (key >> 8) & 255, (key >> 16) & 255]

/* quantize takes no weights, so each color repeats in proportion to its count. */
const weightedColors = (colors: Iterable<readonly [readonly number[], number]>, total: number): Uint8ClampedArray => {
    const values: number[] = []
    const divisor = Math.max(1, Math.ceil(total / SAMPLES_PER_FRAME))
    for (const [[red, green, blue], count] of colors) {
        if (count === 0) continue
        for (let repetition = Math.max(1, Math.floor(count / divisor)); repetition > 0; repetition -= 1) {
            values.push(red!, green!, blue!, 255)
        }
    }
    return new Uint8ClampedArray(values)
}

const nearestIndex = (color: readonly number[], palette: GifPalette): number => {
    let best = 0
    let bestDistance = Infinity
    palette.forEach((entry, index) => {
        const distance = (entry[0]! - color[0]!) ** 2 + (entry[1]! - color[1]!) ** 2 + (entry[2]! - color[2]!) ** 2
        if (distance < bestDistance) {
            best = index
            bestDistance = distance
        }
    })
    return best
}

/* With `transparent`, index 0 is the clear entry and up to 255 opaque colors follow it. */
export const buildGifPalette = (counts: GifColorCounts): GifColorTable => {
    const { exact, histogram, transparent } = counts
    const slots = transparent ? 255 : 256
    const offset = transparent ? 1 : 0
    let opaque: GifPalette
    let indices: Map<number, number> | null = null
    if (exact && exact.size <= slots) {
        const keys = [...exact.keys()]
        opaque = keys.map(unpack)
        indices = new Map(keys.map((key, index) => [key, index + offset]))
    } else if (exact) {
        const total = [...exact.values()].reduce((sum, count) => sum + count, 0)
        opaque = quantize(weightedColors([...exact].map(([key, count]) => [unpack(key), count] as const), total), slots, { format: 'rgb565' })
        indices = new Map([...exact.keys()].map((key) => [key, nearestIndex(unpack(key), opaque) + offset]))
    } else {
        const total = histogram.reduce((sum, count) => sum + count, 0)
        const buckets = Array.from(histogram, (count, bucket) =>
            [[((bucket >> 8) & 15) * 17, ((bucket >> 4) & 15) * 17, (bucket & 15) * 17], count] as const)
        // gifenc 1.0.3's quantize throws on an empty input, which a fully clear animation gives it.
        opaque = total === 0 ? [] : quantize(weightedColors(buckets, total), slots, { format: 'rgb565' })
    }
    if (opaque.length === 0) opaque = [[0, 0, 0]]
    return { palette: transparent ? [[0, 0, 0], ...opaque] : opaque, transparent, indices }
}

export const indexGifFrame = (rgba: Uint8ClampedArray, { palette, transparent, indices }: GifColorTable): Uint8Array => {
    if (!indices) {
        if (!transparent) return applyPalette(rgba, palette, 'rgb565')
        const indexed = applyPalette(rgba, palette.slice(1), 'rgb565')
        for (let pixel = 0; pixel < indexed.length; pixel += 1) {
            indexed[pixel] = rgba[pixel * 4 + 3]! < ALPHA_CUTOFF ? 0 : indexed[pixel]! + 1
        }
        return indexed
    }
    const texels = texelsOf(rgba)
    const indexed = new Uint8Array(texels.length)
    const opaque = transparent ? palette.slice(1) : palette
    let lastKey = -1
    let lastIndex = 0
    for (let pixel = 0; pixel < texels.length; pixel += 1) {
        const texel = texels[pixel]!
        if (transparent && texel >>> 24 < ALPHA_CUTOFF) continue
        const key = texel & 0xffffff
        if (key !== lastKey) {
            lastKey = key
            let index = indices.get(key)
            // Only a frame rendered again after counting can bring a color the map has not seen.
            if (index === undefined) {
                index = nearestIndex(unpack(key), opaque) + (transparent ? 1 : 0)
                if (indices.size < EXACT_COLOR_CAP * 2) indices.set(key, index)
            }
            lastIndex = index
        }
        indexed[pixel] = lastIndex
    }
    return indexed
}
