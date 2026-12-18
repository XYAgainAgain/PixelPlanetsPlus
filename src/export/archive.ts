import { Zip, ZipPassThrough } from 'fflate'
import { throwIfAborted } from './raster'

export interface ArchiveEntry {
    name: string
    data: Uint8Array
}

/* Stored uncompressed, since PNGs gain nothing from deflate. */
export const storeZip = (
    entries: readonly ArchiveEntry[],
    signal?: AbortSignal,
    onEntry?: (completed: number, total: number) => void,
): Blob => {
    // fflate writes local calendar fields, so a date built from them serializes the same in every time zone.
    const fixedDate = new Date(2000, 0, 1, 12)
    const parts: Uint8Array[] = []
    let failure: Error | null = null
    let finished = false
    const archive = new Zip((error, data, final) => {
        if (error) failure = error
        else {
            parts.push(data)
            finished ||= final
        }
    })
    try {
        entries.forEach(({ name, data }, index) => {
            throwIfAborted(signal)
            const file = new ZipPassThrough(name)
            file.mtime = fixedDate
            archive.add(file)
            file.push(data, true)
            onEntry?.(index + 1, entries.length)
        })
        throwIfAborted(signal)
        archive.end()
    } catch (error) {
        archive.terminate()
        throw error
    }
    if (failure) throw failure
    // fflate's pass-through entries write synchronously, so end() has emitted the central directory.
    if (!finished) throw new Error('The ZIP archive did not finish.')
    return new Blob(parts as BlobPart[], { type: 'application/zip' })
}
