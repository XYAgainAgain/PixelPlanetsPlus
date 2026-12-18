import type { PngRequest, PngResponse } from './workerProtocol'

const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
let width = 0
let remainingRows = 0
let deflater: WritableStreamDefaultWriter<BufferSource> | null = null
let previous: Uint32Array | null = null
let canceled = false

const table = new Uint32Array(256)
for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xEDB88320 ^ c >>> 1 : c >>> 1
    table[n] = c >>> 0
}

const crc32 = (type: Uint8Array, data: Uint8Array): number => {
    let crc = 0xFFFFFFFF
    for (const bytes of [type, data]) for (const byte of bytes) crc = table[(crc ^ byte) & 255]! ^ crc >>> 8
    return (crc ^ 0xFFFFFFFF) >>> 0
}

const chunk = (name: string, data: Uint8Array): Uint8Array<ArrayBuffer> => {
    const type = new TextEncoder().encode(name)
    const output = new Uint8Array(data.length + 12)
    const view = new DataView(output.buffer)
    view.setUint32(0, data.length)
    output.set(type, 4)
    output.set(data, 8)
    view.setUint32(data.length + 8, crc32(type, data))
    return output
}

const reply = (message: PngResponse, transfer: Transferable[] = []): void => {
    self.postMessage(message, { transfer })
}

/* None keeps repeated colors matchable and Up suits near-repeat rows; the smallest-residual pick of all five is slower and makes larger sprites. */
const UP_MAX_CHANGED = 0.02

const filterRow = (row: Uint32Array, target: Uint8Array): void => {
    const above = previous
    previous = row
    const limit = width * UP_MAX_CHANGED
    let changed = above ? 0 : Infinity
    for (let x = 0; x < width && changed <= limit; x += 1) if (row[x] !== above![x]) changed += 1
    const bytes = new Uint8Array(row.buffer, row.byteOffset, row.byteLength)
    if (changed > limit) {
        target.set(bytes, 1)
        return
    }
    target[0] = 2
    if (changed === 0) return
    const aboveBytes = new Uint8Array(above!.buffer, above!.byteOffset, above!.byteLength)
    for (let x = 0; x < bytes.length; x += 1) target[x + 1] = bytes[x]! - aboveBytes[x]!
}

const send = (name: string, data: Uint8Array): void => {
    const bytes = chunk(name, data)
    reply({ type: 'chunk', chunk: bytes }, [bytes.buffer])
}

const drain = async (reader: ReadableStreamDefaultReader<Uint8Array>, writer: WritableStreamDefaultWriter<BufferSource>): Promise<void> => {
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (canceled || deflater !== writer) return
            if (done) break
            if (value.length > 0) send('IDAT', value)
        }
        send('IEND', new Uint8Array())
        reply({ type: 'done' })
    } catch (error) {
        if (!canceled && deflater === writer) reply({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
}

self.addEventListener('message', async (event: MessageEvent<PngRequest>) => {
    try {
        const request = event.data
        if (request.type === 'cancel') {
            canceled = true
            const writer = deflater
            deflater = null
            await writer?.abort().catch(() => {})
            return
        }
        if (request.type === 'start') {
            width = request.width
            remainingRows = request.height
            previous = null
            canceled = false
            const header = new Uint8Array(13)
            const view = new DataView(header.buffer)
            view.setUint32(0, width)
            view.setUint32(4, request.height)
            header.set([8, 6, 0, 0, 0], 8)
            const start = new Uint8Array(signature.length + 25)
            start.set(signature)
            start.set(chunk('IHDR', header), signature.length)
            reply({ type: 'chunk', chunk: start }, [start.buffer])
            // CompressionStream, not fflate 0.8.3's streaming Zlib, which emits invalid distances on long flat runs.
            const compressor = new CompressionStream('deflate')
            const writer = compressor.writable.getWriter()
            deflater = writer
            void drain(compressor.readable.getReader(), writer)
            reply({ type: 'ready' })
            return
        }
        if (!deflater || canceled) throw new Error('PNG encoder is not active.')
        if (request.type === 'band') {
            if (request.rows.length !== request.rowCount * width * 4 || request.rowCount > remainingRows) {
                throw new Error('PNG band dimensions do not match the image.')
            }
            const stride = width * 4
            const filtered = new Uint8Array(request.rowCount * (stride + 1))
            const pixels = new Uint32Array(request.rows.buffer, request.rows.byteOffset, request.rowCount * width)
            for (let rowIndex = 0; rowIndex < request.rowCount; rowIndex += 1) {
                filterRow(pixels.subarray(rowIndex * width, (rowIndex + 1) * width), filtered.subarray(rowIndex * (stride + 1), (rowIndex + 1) * (stride + 1)))
            }
            remainingRows -= request.rowCount
            await deflater.write(filtered)
            reply({ type: 'progress', rows: request.rowCount })
            return
        }
        if (remainingRows !== 0) throw new Error(`PNG encoder is missing ${remainingRows} rows.`)
        await deflater.close()
    } catch (error) {
        if (!canceled) reply({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
})
