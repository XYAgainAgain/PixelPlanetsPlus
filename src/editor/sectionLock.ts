import { setDescribed } from '../ui/dom'

/* Editor-only, like a light's lock: it never reaches links or exports. */
export interface SectionLock {
    readonly locked: () => boolean
    set: (locked: boolean) => void
    /* After any code that enables the section's controls */
    apply: () => void
}

/* `root` holds a `[data-part="lock"]` button and a `[data-part="locked"]` hint; `also` are more sections it holds. */
export const createSectionLock = (root: HTMLElement, onToggle: (locked: boolean) => void, also: readonly HTMLElement[] = []): SectionLock => {
    const button = root.querySelector<HTMLButtonElement>('[data-part="lock"]')!
    const hint = root.querySelector<HTMLElement>('[data-part="locked"]')!
    const hints = [root, ...also].flatMap((section) => [...section.querySelectorAll<HTMLElement>('[data-part="locked"]')])
    // Only the controls the lock disabled come back, so one a type can't use stays off.
    const held = new Set<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>()
    let locked = false

    const apply = (): void => {
        button.ariaPressed = String(locked)
        for (const each of hints) each.hidden = !locked
        if (!locked) {
            for (const control of held) {
                control.disabled = false
                setDescribed(control, hint.id, false)
            }
            held.clear()
            return
        }
        const controls = [root, ...also].flatMap((section) => [...section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
            ':is(input, select, button):not(.ui-tip, [data-part="lock"], [data-part="toggle"])')])
        for (const control of controls) {
            if (control.disabled && !held.has(control)) continue
            control.disabled = true
            setDescribed(control, hint.id, true)
            held.add(control)
        }
    }
    button.addEventListener('click', (event) => {
        // A button in a <summary> would also fold the section.
        event.preventDefault()
        locked = !locked
        apply()
        onToggle(locked)
    })
    return { locked: () => locked, set: (next) => { locked = next; apply() }, apply }
}
