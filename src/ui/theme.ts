import { part, recall, remember } from './dom'
import { pageSweepHost, themeSweeper } from './themeSweep'

export const THEMES = [
    { id: 'indigo', name: 'Nebula Indigo', short: 'Indigo' },
    { id: 'ha-pink', name: 'Hα Pink', short: 'Hα Pink' },
    { id: 'phosphor', name: 'Phosphor', short: 'Phosphor' },
] as const

export type Theme = typeof THEMES[number]

const THEME_KEY = 'theme'
const NAME_MS = 1600

const themeById = (id: string | null): Theme => THEMES.find((theme) => theme.id === id) ?? THEMES[0]

/* The page's <head> also applies the saved theme, before the first paint. */
export const setupThemes = (button: HTMLButtonElement, onChange: (theme: Theme) => void = () => {}): void => {
    const label = part(button, 'name', HTMLElement)
    const use = (theme: Theme): void => {
        document.documentElement.dataset['theme'] = theme.id
        label.textContent = theme.short
        button.setAttribute('aria-label', `Next theme. Active theme: ${theme.name}`)
        onChange(theme)
    }
    const sweeper = themeSweeper<Theme>(pageSweepHost(use, () => button))
    let active = themeById(recall(THEME_KEY))
    use(active)
    let naming = 0
    button.addEventListener('click', () => {
        const from = active
        active = THEMES[(THEMES.indexOf(active) + 1) % THEMES.length] ?? THEMES[0]
        remember(THEME_KEY, active.id)
        // Where the button is only Prince Peony, the new theme's name appears beside him for a moment.
        button.toggleAttribute('data-named', true)
        clearTimeout(naming)
        naming = window.setTimeout(() => { button.removeAttribute('data-named') }, NAME_MS)
        sweeper.sweep({ from, to: active })
    })
}
