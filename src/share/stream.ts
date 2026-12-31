const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/* Characters. The largest world that the page can make takes about 600. */
export const MAX_PAYLOAD = 1024
/* The Firestore rules cap a stored payload at the same length */
export const MAX_STORED = 512
const PAYLOAD = new RegExp(`^[0-9A-Za-z]{5,${MAX_PAYLOAD}}$`)

export const isPayload = (text: string): boolean => PAYLOAD.test(text)

/* A writer takes each value and returns it; a reader ignores the argument and returns what the payload holds. */
export interface Stream {
    readonly reading: boolean
    range: (value: number, min: number, max: number) => number
    flag: (value: boolean) => boolean
    /* 0 to 0xffffff */
    color: (value: number) => number
}

const widthOf = (span: number): number => BigInt(span).toString(2).length

const checked = (value: number, min: number, max: number): number => {
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${value} is outside ${min} to ${max}`)
    return value
}

const withFlag = (reading: boolean, range: Stream['range']): Stream =>
    ({ reading, range, flag: (value) => range(value ? 1 : 0, 0, 1) === 1, color: (value) => range(value, 0, 0xffffff) })
const SHADES = 31
/* The same stream with 5 bits a channel, for a world too long for a short code */
export const coarse = <T extends Stream>(io: T): T => ({
    ...io,
    color: (value) => [16, 8, 0].reduce((color, shift) => {
        const shade = io.range(Math.round(checked(value >> shift & 255, 0, 255) * SHADES / 255), 0, SHADES)
        return color + Math.round(shade * 255 / SHADES) * 2 ** shift
    }, 0),
})

// Low bits first; a 1 above the last field marks the end, so missing and extra bits both show
export const createWriter = (): Stream & { finish: () => string } => {
    let bits = 0n
    let length = 0
    return {
        ...withFlag(false, (value, min, max) => {
            bits |= BigInt(checked(value, min, max) - min) << BigInt(length)
            length += widthOf(max - min)
            return value
        }),
        finish: () => {
            let rest = bits | 1n << BigInt(length)
            let text = ''
            for (; rest > 0n; rest /= 62n) text = DIGITS[Number(rest % 62n)]! + text
            return text
        },
    }
}

export const createReader = (payload: string): Stream & { finish: () => void } => {
    if (!isPayload(payload)) throw new RangeError(`not 5 to ${MAX_PAYLOAD} letters and digits`)
    let bits = 0n
    for (const digit of payload) bits = bits * 62n + BigInt(DIGITS.indexOf(digit))
    return {
        ...withFlag(true, (_value, min, max) => {
            const width = widthOf(max - min)
            const value = Number(BigInt.asUintN(width, bits)) + min
            bits >>= BigInt(width)
            if (bits === 0n) throw new RangeError('ends too early')
            return checked(value, min, max)
        }),
        finish: () => { if (bits !== 1n) throw new RangeError('has extra data at the end') },
    }
}
