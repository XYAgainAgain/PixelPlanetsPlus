import { clamp } from './color'

export interface NumberRange {
    readonly min: number
    readonly max: number
    /* NaN for step="any" */
    readonly step: number
}

// Drops floating-point noise like 3 × 0.1
const clean = (value: number): number => Number(value.toFixed(12))

export const settleNumber = (text: string, { min, max, step }: NumberRange): number | null => {
    const typed = text.trim() === '' ? NaN : Number(text)
    if (!Number.isFinite(typed)) return null
    const value = clamp(typed, min, max)
    if (!(step > 0)) return value
    const base = Number.isFinite(min) ? min : 0
    const snapped = clean(base + Math.round((value - base) / step) * step)
    return snapped > max ? clean(snapped - step) : snapped
}

const limit = (text: string, fallback: number): number => text === '' ? fallback : Number(text)

export const setupNumberField = (input: HTMLInputElement, onCommit: (value: number) => void): void => {
    let last = input.value
    input.addEventListener('focus', () => { last = input.value })
    input.addEventListener('change', () => {
        const value = settleNumber(input.value, {
            min: limit(input.min, -Infinity), max: limit(input.max, Infinity), step: limit(input.step, 1),
        })
        if (value === null) {
            input.value = last
            return
        }
        input.value = String(value)
        last = input.value
        onCommit(value)
    })
}
