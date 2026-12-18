/* Past this, browsers and vector editors choke, and the rectangle lists would crowd the 512 MB save ceiling. */
export const SVG_MAX_BYTES = 64 * 1024 * 1024

// The shortest forms: "m0-1h1v1H0z", and `<path fill="#000" d=""/>` with its newline
const MIN_RECT_BYTES = 11
const MIN_PATH_BYTES = 25
// Int32 x, y, width, height per rectangle, with up to 1.5× growth slack
const STORED_RECT_BYTES = 24
// The builder's worst-case rectangle storage before a size refusal frees it
export const SVG_RECT_STORE_BYTES = Math.ceil(SVG_MAX_BYTES / MIN_RECT_BYTES) * STORED_RECT_BYTES

export interface RectGroup {
    // Straight-alpha sRGB, 0–255 each
    rgba: readonly [number, number, number, number]
    // x, y, width, height per rectangle, in canvas pixels
    rects: Int32Array
}

export interface RectSet {
    width: number
    height: number
    groups: readonly RectGroup[]
    rectCount: number
    minimumBytes: number
    // True once minimumBytes passes the builder's limit; the rectangles are dropped.
    refused: boolean
}

const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const digits = (value: number): number => {
    let count = value < 0 ? 2 : 1
    for (let rest = Math.abs(value); rest >= 10; rest = Math.floor(rest / 10)) count += 1
    return count
}

const header = (width: number, height: number, grid: number, title: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width / grid} ${height / grid}" shape-rendering="crispEdges">\n<title>${escapeText(title)}</title>\n`
const FOOTER = '</svg>\n'
const wrapperBytes = (width: number, height: number, grid: number, title: string): number =>
    new TextEncoder().encode(header(width, height, grid, title) + FOOTER).length

/* Merges same-color runs per row, then stacks runs with equal x, width, and color down the rows into one rectangle. Fed in bands of whole rows. */
export const createRectBuilder = (width: number, height: number, maxBytes = Infinity) => {
    const groups = new Map<number, { rgba: [number, number, number, number], rects: Int32Array, length: number }>()
    let openX: number[] = []
    let openW: number[] = []
    let openKey: number[] = []
    let openY: number[] = []
    let y = 0
    let rectCount = 0
    // The viewBox can shrink to one digit per side, and the title can be empty.
    let minimumBytes = wrapperBytes(1, 1, 1, '') + digits(width) + digits(height) - 2
    let refused = false
    const keyBytes = new Uint8Array(4)
    const keyView = new Uint32Array(keyBytes.buffer)

    const refuse = (): void => {
        refused = true
        groups.clear()
        openX = []
        openW = []
        openKey = []
        openY = []
    }

    const close = (index: number): void => {
        const key = openKey[index]!
        let group = groups.get(key)
        if (!group) {
            keyView[0] = key
            group = { rgba: [keyBytes[0]!, keyBytes[1]!, keyBytes[2]!, keyBytes[3]!], rects: new Int32Array(64), length: 0 }
            groups.set(key, group)
            minimumBytes += MIN_PATH_BYTES
        }
        if (group.length === group.rects.length) {
            const grown = new Int32Array(Math.ceil(group.rects.length * 1.5 / 4) * 4)
            grown.set(group.rects)
            group.rects = grown
        }
        const top = openY[index]!
        const at = group.length
        group.rects[at] = openX[index]!
        group.rects[at + 1] = top
        group.rects[at + 2] = openW[index]!
        group.rects[at + 3] = y - top
        group.length += 4
        rectCount += 1
        minimumBytes += MIN_RECT_BYTES
    }

    // False once the file is proven too big, so later bands are skipped
    const addRows = (pixels: Uint8Array | Uint8ClampedArray, rowCount: number): boolean => {
        if (pixels.length !== width * rowCount * 4 || y + rowCount > height) throw new Error('SVG band dimensions do not match the image.')
        if (refused) return false
        const aligned = pixels.byteOffset % 4 === 0 ? pixels : pixels.slice()
        const words = new Uint32Array(aligned.buffer, aligned.byteOffset, width * rowCount)
        for (let row = 0; row < rowCount; row += 1) {
            const base = row * width
            const nextX: number[] = []
            const nextW: number[] = []
            const nextKey: number[] = []
            const nextY: number[] = []
            let open = 0
            let x = 0
            while (x < width) {
                const key = words[base + x]!
                let end = x + 1
                while (end < width && words[base + end] === key) end += 1
                if (pixels[(base + x) * 4 + 3] !== 0) {
                    while (open < openX.length && openX[open]! < x) close(open++)
                    if (open < openX.length && openX[open] === x && openW[open] === end - x && openKey[open] === key) {
                        nextY.push(openY[open]!)
                        open += 1
                    } else {
                        nextY.push(y)
                    }
                    nextX.push(x)
                    nextW.push(end - x)
                    nextKey.push(key)
                }
                x = end
            }
            while (open < openX.length) close(open++)
            openX = nextX
            openW = nextW
            openKey = nextKey
            openY = nextY
            y += 1
            if (minimumBytes + openX.length * MIN_RECT_BYTES > maxBytes) {
                minimumBytes += openX.length * MIN_RECT_BYTES
                refuse()
                return false
            }
        }
        return true
    }

    const finish = (): RectSet => {
        if (!refused) {
            if (y !== height) throw new Error(`SVG builder is missing ${height - y} rows.`)
            for (let index = 0; index < openX.length; index += 1) close(index)
            openX = []
            if (minimumBytes > maxBytes) refuse()
        }
        return {
            width,
            height,
            groups: Array.from(groups.values(), ({ rgba, rects, length }) => ({ rgba, rects: rects.subarray(0, length) })),
            rectCount,
            minimumBytes,
            refused,
        }
    }

    return { addRows, finish }
}

const gcd = (a: number, b: number): number => {
    while (b) [a, b] = [b, a % b]
    return a
}

// The largest grid every rectangle and the canvas sit on, so a planet on its zoom grid writes art pixels.
export const commonGrid = (set: RectSet): number => {
    let grid = gcd(set.width, set.height)
    for (const { rects } of set.groups) {
        for (let index = 0; index < rects.length && grid > 1; index += 1) grid = gcd(grid, rects[index]!)
        if (grid === 1) break
    }
    return grid
}

const hex = (value: number): string => value.toString(16).padStart(2, '0')

const fillAttributes = ([r, g, b, a]: readonly number[]): string => {
    const short = [r, g, b].every((value) => value! % 17 === 0)
    const color = short ? `#${[r, g, b].map((value) => (value! / 17).toString(16)).join('')}` : `#${hex(r!)}${hex(g!)}${hex(b!)}`
    if (a === 255) return `fill="${color}"`
    /* Rounded up, so opacity × 255 lands within half a step above the alpha and both rounding and truncating renderers recover it. */
    const opacity = Math.ceil(a! / 255 * 1000) / 1000
    return `fill="${color}" fill-opacity="${String(opacity).replace(/^0/, '')}"`
}


// Bytes up to the limit, then only a count, so an oversized file reports its exact size.
const createByteWriter = (limit: number) => {
    let buffer: Uint8Array<ArrayBuffer> = new Uint8Array(Math.min(limit, 1 << 16))
    let length = 0
    const encoder = new TextEncoder()
    const room = (extra: number): boolean => {
        if (length + extra > limit) return false
        if (length + extra > buffer.length) {
            const grown = new Uint8Array(Math.min(limit, Math.max(length + extra, buffer.length * 2)))
            grown.set(buffer.subarray(0, length))
            buffer = grown
        }
        return true
    }
    const byte = (value: number): void => {
        if (room(1)) buffer[length] = value
        length += 1
    }
    const number = (value: number): void => {
        const count = digits(value)
        if (!room(count)) {
            length += count
            return
        }
        let rest = Math.abs(value)
        for (let at = length + count - 1; at >= length + (value < 0 ? 1 : 0); at -= 1) {
            buffer[at] = 48 + rest % 10
            rest = Math.floor(rest / 10)
        }
        if (value < 0) buffer[length] = 45
        length += count
    }
    const text = (value: string): void => {
        const bytes = encoder.encode(value)
        if (room(bytes.length)) buffer.set(bytes, length)
        length += bytes.length
    }
    return { byte, number, text, length: () => length, bytes: () => length <= limit ? buffer.subarray(0, length) : null }
}

const SPACE = 32
const [UPPER_M, LOWER_M, LOWER_H, UPPER_H, LOWER_V, LOWER_Z] = [...'MmhHvz'].map((letter) => letter.charCodeAt(0)) as [number, number, number, number, number, number]

/* The file's exact UTF-8 bytes, or only its exact size when that passes maxBytes. */
export const writeSvg = (set: RectSet, title: string, maxBytes = Infinity): { size: number, bytes: Uint8Array<ArrayBuffer> | null } => {
    if (set.refused) throw new Error('This rectangle set was refused.')
    const grid = commonGrid(set)
    const out = createByteWriter(maxBytes)
    out.text(header(set.width, set.height, grid, title))
    const pair = (a: number, b: number): void => {
        out.number(a)
        if (b >= 0) out.byte(SPACE)
        out.number(b)
    }
    const pairBytes = (a: number, b: number): number => digits(a) + digits(b) + (b < 0 ? 0 : 1)
    for (const { rgba, rects } of set.groups) {
        out.text(`<path ${fillAttributes(rgba)} d="`)
        let prevX = 0
        let prevY = 0
        for (let index = 0; index < rects.length; index += 4) {
            const x = rects[index]! / grid
            const y = rects[index + 1]! / grid
            const w = rects[index + 2]! / grid
            if (index > 0 && pairBytes(x - prevX, y - prevY) < pairBytes(x, y)) {
                out.byte(LOWER_M)
                pair(x - prevX, y - prevY)
            } else {
                out.byte(UPPER_M)
                pair(x, y)
            }
            out.byte(LOWER_H)
            out.number(w)
            out.byte(LOWER_V)
            out.number(rects[index + 3]! / grid)
            if (digits(-w) <= digits(x)) {
                out.byte(LOWER_H)
                out.number(-w)
            } else {
                out.byte(UPPER_H)
                out.number(x)
            }
            out.byte(LOWER_Z)
            prevX = x
            prevY = y
        }
        out.text('"/>\n')
    }
    out.text(FOOTER)
    return { size: out.length(), bytes: out.bytes() }
}
