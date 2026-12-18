import { recall, remember } from './dom'

const KEY = 'closed-sections'

const readClosed = (): Set<string> => {
    try {
        const saved: unknown = JSON.parse(recall(KEY) ?? '[]')
        return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [])
    } catch {
        return new Set()
    }
}

export const setupCard = (card: Element): void => {
    const toggle = card.querySelector<HTMLButtonElement>('.ui-card-toggle')
    const body = card.querySelector<HTMLElement>('.ui-body')
    if (!toggle || !body) throw new Error('A card needs a toggle and a body')
    toggle.addEventListener('click', () => {
        body.hidden = !body.hidden
        toggle.ariaExpanded = String(!body.hidden)
    })
}

/* Remembers which <details class="ui-section" id="…"> elements the user closed. */
export const setupSections = (scope: ParentNode): void => {
    const closed = readClosed()
    for (const section of scope.querySelectorAll<HTMLDetailsElement>('details.ui-section[id]')) {
        if (closed.has(section.id)) section.open = false
        section.addEventListener('toggle', () => {
            const latest = readClosed()
            if (latest.has(section.id) !== section.open) return
            if (section.open) latest.delete(section.id)
            else latest.add(section.id)
            remember(KEY, JSON.stringify([...latest]))
        })
    }
}
