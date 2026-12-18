/* value is a button's data-value; null releases them all. */
export const pressSegment = (group: HTMLElement, value: string | null): void => {
    for (const button of group.querySelectorAll<HTMLButtonElement>('button[data-value]')) {
        button.setAttribute('aria-pressed', String(button.dataset['value'] === value))
    }
}

export const setupSegments = (group: HTMLElement, onPick: (value: string) => void): void => {
    group.addEventListener('click', (event) => {
        const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-value]') : null
        const value = button?.dataset['value']
        if (value === undefined || button?.getAttribute('aria-pressed') === 'true') return
        pressSegment(group, value)
        onPick(value)
    })
}

export type SegmentField = HTMLElement & { value: string }

/* Read and written like a select; a pick fires input and change */
export const segmentField = (group: HTMLElement): SegmentField => {
    setupSegments(group, () => {
        group.dispatchEvent(new Event('input', { bubbles: true }))
        group.dispatchEvent(new Event('change', { bubbles: true }))
    })
    Object.defineProperty(group, 'value', {
        configurable: true,
        get: () => group.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.dataset['value'] ?? '',
        set: (value: unknown) => { pressSegment(group, String(value)) },
    })
    return group as SegmentField
}
