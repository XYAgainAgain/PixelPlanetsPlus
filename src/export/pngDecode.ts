import { unzlibSync } from 'fflate'

// 8-bit RGBA without interlacing, the only layout the star sheets use.
export const decodeRgbaPng = (bytes: Uint8Array): { width: number, height: number, data: Uint8ClampedArray } => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16)
    const height = view.getUint32(20)
    if (bytes[24] !== 8 || bytes[25] !== 6 || bytes[28] !== 0) throw new Error('Only 8-bit RGBA PNGs without interlacing can be decoded.')
    const stride = width * 4
    const compressed = new Uint8Array(bytes.length)
    let compressedLength = 0
    for (let offset = 8; offset < bytes.length; offset += view.getUint32(offset) + 12) {
        if (view.getUint32(offset + 4) !== 0x49444154) continue // IDAT
        const chunk = bytes.subarray(offset + 8, offset + 8 + view.getUint32(offset))
        compressed.set(chunk, compressedLength)
        compressedLength += chunk.length
    }
    const filtered = unzlibSync(compressed.subarray(0, compressedLength))
    if (filtered.length !== (stride + 1) * height) throw new Error('The PNG data is incomplete.')
    const data = new Uint8ClampedArray(stride * height)
    for (let y = 0; y < height; y += 1) {
        const filter = filtered[y * (stride + 1)]!
        for (let x = 0; x < stride; x += 1) {
            const target = y * stride + x
            const left = x >= 4 ? data[target - 4]! : 0
            const above = y > 0 ? data[target - stride]! : 0
            const upperLeft = x >= 4 && y > 0 ? data[target - stride - 4]! : 0
            const toLeft = Math.abs(above - upperLeft)
            const toAbove = Math.abs(left - upperLeft)
            const toUpperLeft = Math.abs(left + above - 2 * upperLeft)
            const paeth = toLeft <= toAbove && toLeft <= toUpperLeft ? left : toAbove <= toUpperLeft ? above : upperLeft
            const predictor = [0, left, above, (left + above) >> 1, paeth][filter]!
            data[target] = (filtered[y * (stride + 1) + 1 + x]! + predictor) & 255
        }
    }
    return { width, height, data }
}
