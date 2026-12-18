import { refreshSlider } from '../ui/slider'

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const el = document.getElementById(id)
    if (!el) throw new Error(`missing #${id}`)
    return el as T
}

export const moveSlider = (input: HTMLInputElement, value: number): void => {
    input.value = String(value)
    refreshSlider(input)
}

export const showReadout = (input: HTMLInputElement, text: string): void => {
    $(`${input.id}-value`).textContent = text
    input.setAttribute('aria-valuetext', text)
}

export const signed = (value: number, decimals = 0): string => `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`

/* finished is false while input may keep coming, as in a drag. */
export type OnEdit = (finished: boolean) => void
