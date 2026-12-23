let reducedMotion: MediaQueryList | null | undefined
let changes = 0

export const calm = (): boolean => {
    if (reducedMotion === undefined) {
        reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
        reducedMotion?.addEventListener('change', () => { changes += 1 })
    }
    return reducedMotion?.matches ?? false
}
/* Grows with each change, so a paused live view redraws */
export const calmChanges = (): number => changes
