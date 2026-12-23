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

export const fieldMarkup = (id: string, label: string, control: string, tip = id): string => `<div class="ui-field"><div class="ui-row"><label class="ui-label" for="${id}">${label}</label>
    <button type="button" class="ui-tip" data-tip="${tip}" aria-label="About ${label}">?</button><span class="ui-row-end"></span></div>
    ${control}<p id="${id}-hint" class="ui-hint" hidden></p></div>`

export const percent = (value: number): string => `${Math.round(value * 100)}%`
export const degrees = (value: number): string => `${value}°`
export const amount = (value: number): string => (value ? percent(value) : 'None')
export const signed = (value: number, decimals = 0): string => `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`

/* finished is false while input may keep coming, as in a drag. */
export type OnEdit = (finished: boolean) => void
