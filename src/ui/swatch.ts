export const paintSwatch = (button: HTMLButtonElement, name: string, hex: string): void => {
    button.style.setProperty('--swatch', hex)
    button.setAttribute('aria-label', `${name}: ${hex}`)
}

export const paintStrip = (strip: HTMLElement, colors: readonly string[]): void => {
    strip.replaceChildren(...colors.map((hex) => {
        const bar = document.createElement('span')
        bar.style.background = hex
        return bar
    }))
}
