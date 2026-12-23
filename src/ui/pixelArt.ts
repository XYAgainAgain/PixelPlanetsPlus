import { clamp } from './color'

const EMPTY = -1

/* Packed colors, or EMPTY */
export interface Sprite {
    readonly width: number
    readonly height: number
    readonly cells: Int32Array
}

export const createSprite = (width: number, height = width): Sprite =>
    ({ width, height, cells: new Int32Array(width * height).fill(EMPTY) })

export const setCell = (sprite: Sprite, x: number, y: number, color: number): void => {
    if (x >= 0 && y >= 0 && x < sprite.width && y < sprite.height) sprite.cells[y * sprite.width + x] = color
}

export const raise = (sprite: Sprite, rows: number): Sprite => {
    const shift = rows * sprite.width
    sprite.cells.copyWithin(0, shift).fill(EMPTY, sprite.cells.length - shift)
    return sprite
}

/* x, y from −1 to 1 across the disc; u, v the same point with the sphere's bulge */
export interface DiscCell {
    readonly column: number
    readonly row: number
    readonly x: number
    readonly y: number
    readonly u: number
    readonly v: number
    /* 1 at a light on the upper left, about −0.3 at the far edge */
    readonly lit: number
}

/* null leaves the cell alone; offset shifts the disc right, for strips */
export const paintDisc = (sprite: Sprite, radius: number, shade: (cell: DiscCell) => number | null, offset = 0, center = sprite.height / 2): Sprite => {
    for (let row = 0; row < sprite.height; row++) {
        for (let column = 0; column < sprite.height; column++) {
            const x = (column + 0.5 - center) / radius
            const y = (row + 0.5 - center) / radius
            const distance = x * x + y * y
            if (distance > 1) continue
            const bulge = 1 / (0.65 + 0.55 * Math.sqrt(1 - distance))
            const color = shade({ column, row, x, y, u: x * bulge, v: y * bulge, lit: 1 - Math.hypot(x + 0.45, y + 0.45) * 0.78 })
            if (color !== null) setCell(sprite, column + offset, row, color)
        }
    }
    return sprite
}

export const outline = (sprite: Sprite, color: number): Sprite => {
    const before = sprite.cells.slice()
    const filled = (x: number, y: number): boolean =>
        x >= 0 && y >= 0 && x < sprite.width && y < sprite.height && before[y * sprite.width + x] !== EMPTY
    for (let y = 0; y < sprite.height; y++) {
        for (let x = 0; x < sprite.width; x++) {
            if (filled(x, y)) continue
            if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) setCell(sprite, x, y, color)
        }
    }
    return sprite
}

export const drawSprite = (canvas: HTMLCanvasElement, sprite: Sprite): void => {
    // Setting either one throws the canvas's memory away, even when nothing changes.
    if (canvas.width !== sprite.width) canvas.width = sprite.width
    if (canvas.height !== sprite.height) canvas.height = sprite.height
    const context = canvas.getContext('2d')
    if (!context) return
    const image = context.createImageData(sprite.width, sprite.height)
    const { data } = image
    for (const [index, color] of sprite.cells.entries()) {
        if (color === EMPTY) continue
        data[index * 4] = color >> 16 & 255
        data[index * 4 + 1] = color >> 8 & 255
        data[index * 4 + 2] = color & 255
        data[index * 4 + 3] = 255
    }
    context.putImageData(image, 0, 0)
}

export const isEvenCell = (x: number, y: number): boolean => ((x + y) & 1) === 0

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

/* 4×4, 0–1 */
export const bayer = (x: number, y: number): number => ((BAYER[(y & 3) << 2 | (x & 3)] ?? 0) + 0.5) / 16

const hash = (x: number, y: number, seed: number): number => {
    const wave = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453
    return wave - Math.floor(wave)
}

const noise = (x: number, y: number, seed: number): number => {
    const left = Math.floor(x)
    const top = Math.floor(y)
    const smooth = (t: number): number => t * t * (3 - 2 * t)
    const across = smooth(x - left)
    const down = smooth(y - top)
    const upper = hash(left, top, seed) * (1 - across) + hash(left + 1, top, seed) * across
    const lower = hash(left, top + 1, seed) * (1 - across) + hash(left + 1, top + 1, seed) * across
    return upper * (1 - down) + lower * down
}

/* 0–1 */
export const fbm = (x: number, y: number, octaves: number, seed: number): number => {
    let sum = 0
    let total = 0
    let frequency = 1
    for (let octave = 0; octave < clamp(octaves, 1, 6); octave++) {
        const weight = 0.5 ** (octave + 1)
        sum += noise(x * frequency, y * frequency, seed + octave * 13.7) * weight
        total += weight
        frequency *= 2.02
    }
    return sum / total
}
