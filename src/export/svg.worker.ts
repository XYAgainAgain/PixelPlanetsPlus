import { createRectBuilder, writeSvg } from './svgPaths'

type Request =
    | { type: 'start', width: number, height: number, maxBytes: number }
    | { type: 'band', rows: Uint8ClampedArray, rowCount: number }
    | { type: 'finish', title: string }

// `atLeast` marks a size proven only as a lower bound, from rows read so far.
export type SvgWorkerResponse =
    | { type: 'ready' }
    | { type: 'too-big', bytes: number, atLeast: boolean }
    | { type: 'done', blob: Blob }
    | { type: 'error', message: string }

let builder: ReturnType<typeof createRectBuilder> | null = null
let maxBytes = Infinity

const reply = (message: SvgWorkerResponse): void => { self.postMessage(message) }

self.addEventListener('message', (event: MessageEvent<Request>) => {
    try {
        const request = event.data
        if (request.type === 'start') {
            maxBytes = request.maxBytes
            builder = createRectBuilder(request.width, request.height, maxBytes)
            reply({ type: 'ready' })
            return
        }
        if (!builder) throw new Error('SVG builder is not active.')
        if (request.type === 'band') {
            if (builder.addRows(request.rows, request.rowCount)) {
                reply({ type: 'ready' })
                return
            }
            const { minimumBytes } = builder.finish()
            builder = null
            reply({ type: 'too-big', bytes: minimumBytes, atLeast: true })
            return
        }
        const set = builder.finish()
        builder = null
        if (set.refused) {
            reply({ type: 'too-big', bytes: set.minimumBytes, atLeast: true })
            return
        }
        const { size, bytes } = writeSvg(set, request.title, maxBytes)
        if (!bytes) {
            reply({ type: 'too-big', bytes: size, atLeast: false })
            return
        }
        const blob = new Blob([bytes], { type: 'image/svg+xml' })
        if (blob.size !== size) throw new Error(`SVG Blob holds ${blob.size} bytes, not ${size}.`)
        reply({ type: 'done', blob })
    } catch (error) {
        builder = null
        reply({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
})
