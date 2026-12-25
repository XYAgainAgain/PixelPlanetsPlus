export const part = <T extends Element>(root: ParentNode, name: string, type: new () => T): T => {
    const element = root.querySelector(`[data-part="${name}"]`)
    if (!(element instanceof type)) throw new Error(`Expected ${type.name} at data-part="${name}"`)
    return element
}

// WebKit drops a click whose text node is replaced mid-press
export const setText = (node: Node, text: string): void => {
    if (node.textContent !== text) node.textContent = text
}

const PREFIX = 'ppp-'

// Storage throws in private windows and on some file:// pages.
export const remember = (key: string, value: string): void => {
    try {
        localStorage.setItem(PREFIX + key, value)
    } catch { /* forgotten on reload */ }
}

export const recall = (key: string): string | null => {
    try {
        return localStorage.getItem(PREFIX + key)
    } catch {
        return null
    }
}

export const setDescribed = (element: Element, id: string, described: boolean): void => {
    const ids = new Set(element.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean))
    if (described) ids.add(id)
    else ids.delete(id)
    if (ids.size > 0) element.setAttribute('aria-describedby', [...ids].join(' '))
    else element.removeAttribute('aria-describedby')
}

let announcer: HTMLElement | undefined
let speaking = 0

export const announce = (text: string): void => {
    if (!announcer) {
        announcer = document.createElement('p')
        announcer.className = 'ui-spoken'
        announcer.setAttribute('role', 'status')
        document.body.append(announcer)
    }
    const region = announcer
    region.textContent = ''
    // A live region speaks only when its text changes after it is on the page.
    clearTimeout(speaking)
    speaking = window.setTimeout(() => { region.textContent = text }, 50)
}

const EDGE = 8

export interface Placement {
    readonly side: 'above' | 'below'
    /* px from the box's left edge */
    readonly arrow: number
}

export const placeBeside = (box: HTMLElement, anchor: Element, prefer: Placement['side'], gap = 10): Placement => {
    const at = anchor.getBoundingClientRect()
    const { width, height } = box.getBoundingClientRect()
    const above = at.top - gap - height
    const below = at.bottom + gap
    const fitsAbove = above >= EDGE
    const fitsBelow = below + height <= innerHeight - EDGE
    const roomier = at.top > innerHeight - at.bottom ? 'above' : 'below'
    const side = fitsAbove && fitsBelow ? prefer : fitsAbove ? 'above' : fitsBelow ? 'below' : roomier
    const center = at.left + at.width / 2
    const left = Math.max(EDGE, Math.min(center - width / 2, document.documentElement.clientWidth - EDGE - width))
    const top = Math.max(EDGE, Math.min(side === 'above' ? above : below, innerHeight - EDGE - height))
    box.style.left = `${Math.round(left)}px`
    box.style.top = `${Math.round(top)}px`
    return { side, arrow: Math.max(12, Math.min(width - 12, center - left)) }
}
