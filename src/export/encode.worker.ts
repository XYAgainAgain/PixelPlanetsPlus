import { GIFEncoder, type GifEncoderInstance } from 'gifenc'
import { buildGifPalette, countGifColors, createGifColorCounts, indexGifFrame, type GifColorTable } from './gifPalette'
import type { GifRequest, GifResponse } from './workerProtocol'

let width = 0
let height = 0
let transparent = true
let counts = createGifColorCounts(0, transparent)
let table: GifColorTable | null = null
let encoder: GifEncoderInstance | null = null
let frameIndex = 0

const reply = (message: GifResponse, transfer: Transferable[] = []): void => {
    self.postMessage(message, { transfer })
}

self.addEventListener('message', (event: MessageEvent<GifRequest>) => {
    try {
        const request = event.data
        if (request.type === 'gif-start') {
            width = request.width
            height = request.height
            transparent = request.transparent
            counts = createGifColorCounts(width, transparent)
            table = null
            encoder = null
            frameIndex = 0
            reply({ type: 'ready' })
            return
        }
        if (request.type === 'gif-sample') {
            countGifColors(counts, request.rgba)
            reply({ type: 'ready' })
            return
        }
        if (request.type === 'gif-palette') {
            table = buildGifPalette(counts)
            counts = createGifColorCounts(0, transparent)
            encoder = GIFEncoder()
            reply({ type: 'palette-ready' })
            return
        }
        if (request.type === 'gif-frame') {
            if (!table || !encoder) throw new Error('GIF palette is not ready')
            encoder.writeFrame(indexGifFrame(request.rgba, table), width, height, {
                palette: frameIndex === 0 ? table.palette : undefined,
                transparent,
                transparentIndex: 0,
                // gifenc takes milliseconds and writes whole centiseconds.
                delay: request.delay * 10,
                dispose: transparent ? 2 : undefined,
                repeat: 0,
            })
            frameIndex += 1
            reply({ type: 'frame-ready' })
            return
        }
        if (!encoder) throw new Error('GIF encoder is not ready')
        encoder.finish()
        const bytes = encoder.bytes() as Uint8Array<ArrayBuffer>
        reply({ type: 'done', bytes }, [bytes.buffer])
        encoder = null
    } catch (error: unknown) {
        reply({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
})
