import { setDescribed } from './dom'

type Control = HTMLInputElement | HTMLSelectElement | HTMLButtonElement | HTMLFieldSetElement

export const setAvailable = (control: Control, hint: HTMLElement, available: boolean): void => {
    control.disabled = !available
    hint.hidden = available
    // Screen readers read a description even while it is hidden.
    setDescribed(control, hint.id, !available)
}
