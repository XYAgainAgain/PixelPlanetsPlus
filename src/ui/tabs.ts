export interface Tabs {
    readonly current: string
    select: (name: string) => void
}

/* Wires a role="tablist" whose tabs carry data-tab and aria-controls. onChange runs after the panels switch, onRepeat on a press of the open tab. */
export const setupTabs = (
    list: HTMLElement, onChange: (name: string, previous: string) => void = () => {}, onRepeat: () => void = () => {},
): Tabs => {
    const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')]
    const nameOf = (tab: HTMLElement | undefined): string => tab?.dataset['tab'] ?? ''
    let current = nameOf(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0])

    const show = (): void => {
        for (const tab of tabs) {
            const selected = nameOf(tab) === current
            tab.setAttribute('aria-selected', String(selected))
            tab.tabIndex = selected ? 0 : -1
            const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '')
            if (panel) panel.hidden = !selected
        }
    }

    const select = (name: string): void => {
        if (name === current || !tabs.some((tab) => nameOf(tab) === name)) return
        const previous = current
        current = name
        show()
        onChange(name, previous)
    }

    list.addEventListener('click', (event) => {
        const tab = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="tab"]') : null
        if (!tab) return
        if (nameOf(tab) === current) onRepeat()
        else select(nameOf(tab))
    })
    list.addEventListener('keydown', (event) => {
        if (event.ctrlKey || event.altKey || event.metaKey) return
        const from = tabs.findIndex((tab) => nameOf(tab) === current)
        const to = { ArrowRight: from + 1, ArrowLeft: from - 1, Home: 0, End: -1 }[event.key]
        const tab = to === undefined ? undefined : tabs.at(to % tabs.length)
        if (!tab) return
        event.preventDefault()
        select(nameOf(tab))
        tab.focus()
    })
    show()
    return { get current() { return current }, select }
}
