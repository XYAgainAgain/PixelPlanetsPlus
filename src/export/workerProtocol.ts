export type GifRequest =
    | { type: 'gif-start', width: number, height: number, transparent: boolean }
    | { type: 'gif-sample', rgba: Uint8ClampedArray }
    | { type: 'gif-palette' }
    | { type: 'gif-frame', rgba: Uint8ClampedArray, delay: number }
    | { type: 'gif-finish' }

export type GifResponse =
    | { type: 'ready' }
    | { type: 'palette-ready' }
    | { type: 'frame-ready' }
    | { type: 'done', bytes: Uint8Array<ArrayBuffer> }
    | { type: 'error', message: string }

export type PngRequest =
    | { type: 'start', width: number, height: number }
    | { type: 'band', rows: Uint8ClampedArray, rowCount: number }
    | { type: 'finish' }
    | { type: 'cancel' }

export type PngResponse =
    | { type: 'ready' }
    | { type: 'progress', rows: number }
    | { type: 'chunk', chunk: Uint8Array<ArrayBuffer> }
    | { type: 'done' }
    | { type: 'error', message: string }
