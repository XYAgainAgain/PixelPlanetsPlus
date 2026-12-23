import type { ExportFile } from './contract'

const DEFAULT_MAX_BLOB_BYTES = 512 * 1024 * 1024
// No event says when a clicked download has read its Blob.
const URL_LIFETIME_MS = 60_000

interface SaveFilePickerOptions {
    suggestedName?: string
    types?: { description?: string, accept: Record<string, string[]> }[]
}

interface WritableFileStream {
    write: (data: Blob | Uint8Array) => Promise<void>
    close: () => Promise<void>
    abort: (reason?: unknown) => Promise<void>
}

interface FileHandle {
    createWritable: () => Promise<WritableFileStream>
    getFile: () => Promise<Blob>
    // Chromium 110+
    remove?: () => Promise<void>
}

export interface ExportSaveTarget {
    handle: FileHandle | null
}

type PickerWindow = Window & { showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileHandle> }

export interface SaveExportOptions {
    signal?: AbortSignal
    maxBlobBytes?: number
}

export const acquireExportSaveTarget = async (
    filename: string,
    mediaType: string,
): Promise<ExportSaveTarget> => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        throw new Error('Downloads require a browser DOM environment.')
    }
    const picker = (window as PickerWindow).showSaveFilePicker
    if (!picker) return { handle: null }
    return {
        handle: await picker({
            suggestedName: filename,
            types: [{ accept: { [mediaType]: [`.${filename.split('.').pop() ?? ''}`] } }],
        }),
    }
}

export const saveExportFile = async (
    file: ExportFile,
    options: SaveExportOptions = {},
    target: ExportSaveTarget = { handle: null },
): Promise<void> => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        throw new Error('Downloads require a browser DOM environment.')
    }
    if (target.handle) {
        const writable = await target.handle.createWritable()
        try {
            const reader = file.data.stream().getReader()
            while (true) {
                if (options.signal?.aborted) throw options.signal.reason ?? new DOMException('The save was canceled.', 'AbortError')
                const { done, value } = await reader.read()
                if (done) break
                await writable.write(value)
            }
            await writable.close()
        } catch (error) {
            await writable.abort(error)
            throw error
        }
        return
    }
    const limit = options.maxBlobBytes ?? DEFAULT_MAX_BLOB_BYTES
    if (file.data.size > limit) {
        throw new RangeError('That export is too large for this browser to save directly. Try Chrome or Edge, or reduce the export size.')
    }
    if (options.signal?.aborted) throw options.signal.reason ?? new DOMException('The save was canceled.', 'AbortError')
    const url = URL.createObjectURL(file.data)
    try {
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = file.filename
        anchor.rel = 'noopener'
        anchor.click()
    } finally {
        setTimeout(() => { URL.revokeObjectURL(url) }, URL_LIFETIME_MS)
    }
}

/* The picker creates the file as soon as a name is chosen, so an export that never finishes leaves an empty one. Never throws. */
export const discardSaveTarget = async ({ handle }: ExportSaveTarget): Promise<void> => {
    if (!handle?.remove) return
    try {
        if ((await handle.getFile()).size === 0) await handle.remove()
    } catch { /* the export's error matters more */ }
}
