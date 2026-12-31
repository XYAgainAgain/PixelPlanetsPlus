import { setDescribed } from '../ui/dom'
import { $ } from './controls'

/* Shows the warning in a slider's hint, with what a reduced motion setting does and doesn't cover */
export const warnOfFlashes = (id: string, calmed: string): void => {
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const hint = $(`${id}-hint`)
    hint.hidden = false
    setDescribed($(id), hint.id, true)
    const show = (): void => { hint.textContent = `⚠ Flash warning!${still.matches ? ` ${calmed}` : ''}` }
    still.addEventListener('change', show)
    show()
}
