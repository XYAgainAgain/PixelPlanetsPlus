import { setText } from './dom'

const VALUE = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!
const INDEX = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')!
const TYPE_PAUSE = 600
const GAP = 4
const EDGE = 8

/* The <select> stays as the value everything else reads and writes */
export const setupSelect = (select: HTMLSelectElement): void => {
    if (select.hasAttribute('data-enhanced')) return
    const id = select.id || `select-${Math.random().toString(36).slice(2)}`
    const button = document.createElement('button')
    const list = document.createElement('div')
    button.type = 'button'
    button.id = `${id}-button`
    button.className = select.className
    button.setAttribute('role', 'combobox')
    button.setAttribute('aria-haspopup', 'listbox')
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute('aria-controls', `${id}-list`)
    list.id = `${id}-list`
    list.className = 'ui-listbox'
    list.setAttribute('role', 'listbox')
    list.popover = 'manual'
    const label = select.labels?.[0] ?? null
    if (label) {
        label.id ||= `${id}-label`
        button.setAttribute('aria-labelledby', label.id)
        list.setAttribute('aria-labelledby', label.id)
    } else if (select.ariaLabel) {
        button.ariaLabel = select.ariaLabel
        list.ariaLabel = select.ariaLabel
    }
    select.dataset['enhanced'] = ''
    select.tabIndex = -1
    select.setAttribute('aria-hidden', 'true')
    select.after(button, list)

    let active = -1
    // By identity, so a rebuild that adds or drops options keeps the highlight
    let activeOption: HTMLOptionElement | null = null
    let typed = ''
    let typedAt = 0
    // A Space that picks an option must not reopen the list through the click it fires on release
    let swallowClick = false

    const isOpen = (): boolean => list.matches(':popover-open')
    const options = (): HTMLOptionElement[] => Array.from(select.options)
    const optionId = (index: number): string => `${list.id}-${index}`

    const render = (): void => {
        setText(button, select.selectedOptions[0]?.text ?? '')
        button.disabled = select.disabled
        const about = select.getAttribute('aria-describedby')
        if (about) button.setAttribute('aria-describedby', about)
        else button.removeAttribute('aria-describedby')
        if (select.disabled && isOpen()) close(false)
        else if (isOpen()) {
            build()
            const kept = activeOption?.isConnected && select.contains(activeOption) ? activeOption.index : -1
            setActive(enabled(kept) ? kept : enabled(select.selectedIndex) ? select.selectedIndex : step(-1, 1))
        }
    }

    const optionNode = (option: HTMLOptionElement): HTMLElement => {
        const node = document.createElement('div')
        node.id = optionId(option.index)
        node.className = 'ui-listbox-option'
        node.setAttribute('role', 'option')
        node.dataset['index'] = String(option.index)
        node.textContent = option.text
        node.setAttribute('aria-selected', String(option.selected))
        if (!enabled(option.index)) node.setAttribute('aria-disabled', 'true')
        if (option.title) node.title = option.title
        return node
    }

    const build = (): void => {
        const nodes = Array.from(select.children, (child, place): HTMLElement | null => {
            if (child instanceof HTMLOptionElement) return optionNode(child)
            if (child instanceof HTMLHRElement) {
                const rule = document.createElement('div')
                rule.className = 'ui-listbox-rule'
                rule.setAttribute('role', 'separator')
                return rule
            }
            if (child instanceof HTMLOptGroupElement) {
                const group = document.createElement('div')
                const heading = document.createElement('div')
                heading.id = `${list.id}-group-${place}`
                heading.className = 'ui-listbox-heading'
                heading.textContent = child.label
                group.setAttribute('role', 'group')
                group.setAttribute('aria-labelledby', heading.id)
                group.append(heading, ...Array.from(child.querySelectorAll('option'), optionNode))
                return group
            }
            return null
        })
        list.replaceChildren(...nodes.filter((node) => node !== null))
    }

    function enabled(index: number): boolean {
        const option = select.options[index]
        const group = option?.parentElement
        return option !== undefined && !option.disabled && !(group instanceof HTMLOptGroupElement && group.disabled)
    }

    function step(from: number, direction: 1 | -1, count = 1): number {
        let found = from
        let left = count
        for (let index = from + direction; index >= 0 && index < select.options.length && left > 0; index += direction) {
            if (!enabled(index)) continue
            found = index
            left -= 1
        }
        return found
    }

    function setActive(index: number): void {
        active = index
        activeOption = select.options[index] ?? null
        for (const node of list.querySelectorAll<HTMLElement>('[role="option"]')) node.classList.toggle('is-active', node.dataset['index'] === String(index))
        const node = list.querySelector<HTMLElement>(`#${CSS.escape(optionId(index))}`)
        if (node) {
            button.setAttribute('aria-activedescendant', node.id)
            node.scrollIntoView({ block: 'nearest' })
        } else button.removeAttribute('aria-activedescendant')
    }

    const inSight = (): boolean => {
        if (!button.checkVisibility()) return false
        const box = button.getBoundingClientRect()
        let top = 0
        let left = 0
        let bottom = innerHeight
        let right = innerWidth
        for (let node = button.parentElement; node; node = node.parentElement) {
            const { overflowX, overflowY } = getComputedStyle(node)
            if (overflowX === 'visible' && overflowY === 'visible') continue
            const clip = node.getBoundingClientRect()
            top = Math.max(top, clip.top)
            left = Math.max(left, clip.left)
            bottom = Math.min(bottom, clip.bottom)
            right = Math.min(right, clip.right)
        }
        return box.top >= top - 1 && box.left >= left - 1 && box.bottom <= bottom + 1 && box.right <= right + 1
    }

    const place = (): void => {
        const box = button.getBoundingClientRect()
        list.style.minInlineSize = `${box.width}px`
        list.style.maxBlockSize = ''
        const below = innerHeight - box.bottom - GAP - EDGE
        const above = box.top - GAP - EDGE
        const natural = list.offsetHeight
        const down = natural <= below || below >= above
        const height = Math.min(natural, Math.max(96, down ? below : above), innerHeight - 2 * EDGE)
        list.style.maxBlockSize = `${height}px`
        const width = list.offsetWidth
        const left = Math.max(EDGE, Math.min(box.left, document.documentElement.clientWidth - EDGE - width))
        const top = Math.max(EDGE, Math.min(down ? box.bottom + GAP : box.top - GAP - height, innerHeight - EDGE - height))
        list.style.left = `${Math.round(left)}px`
        list.style.top = `${Math.round(top)}px`
    }

    const outside = (event: PointerEvent): void => {
        const target = event.target as Node
        if (!button.contains(target) && !list.contains(target)) close(false)
    }
    const follow = (event: Event): void => {
        if (event.target === list) return
        if (inSight()) place()
        else close(false)
    }

    const open = (at = select.selectedIndex): void => {
        if (select.disabled || isOpen()) return
        // Safari leaves a clicked button unfocused; the keys below need focus
        button.focus({ preventScroll: true })
        build()
        list.showPopover()
        button.setAttribute('aria-expanded', 'true')
        place()
        setActive(enabled(at) ? at : step(-1, 1))
        document.addEventListener('pointerdown', outside, true)
        addEventListener('scroll', follow, true)
        addEventListener('resize', follow)
    }

    function close(refocus: boolean): void {
        if (!isOpen()) return
        list.hidePopover()
        typed = ''
        typedAt = 0
        button.setAttribute('aria-expanded', 'false')
        button.removeAttribute('aria-activedescendant')
        document.removeEventListener('pointerdown', outside, true)
        removeEventListener('scroll', follow, true)
        removeEventListener('resize', follow)
        if (refocus) button.focus()
    }

    // Closes before the events fire, so their render() calls skip rebuilding the list
    const choose = (index: number, refocus = true): void => {
        if (!enabled(index)) return
        close(refocus)
        if (index === select.selectedIndex) return
        INDEX.set!.call(select, index)
        render()
        select.dispatchEvent(new Event('input', { bubbles: true }))
        select.dispatchEvent(new Event('change', { bubbles: true }))
    }

    // From the next option on, so one repeated letter cycles
    const find = (key: string, from: number): number => {
        const now = performance.now()
        typed = now - typedAt > TYPE_PAUSE ? key : typed + key
        typedAt = now
        const all = options()
        const wanted = typed.toLowerCase()
        const needle = [...wanted].every((letter) => letter === wanted[0]) ? wanted[0]! : wanted
        const start = needle.length === 1 ? from + 1 : Math.max(from, 0)
        for (let offset = 0; offset < all.length; offset++) {
            const index = (start + offset) % all.length
            if (enabled(index) && all[index]!.text.toLowerCase().startsWith(needle)) return index
        }
        return -1
    }

    button.addEventListener('click', () => {
        if (swallowClick) {
            swallowClick = false
            return
        }
        if (isOpen()) close(true)
        else open()
    })

    button.addEventListener('keydown', (event) => {
        const { key, altKey } = event
        const last = select.options.length - 1
        if (!isOpen()) {
            if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
                event.preventDefault()
                open(key === 'Home' ? step(-1, 1) : key === 'End' ? step(last + 1, -1) : select.selectedIndex)
            } else if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey && !altKey) {
                const found = find(key, select.selectedIndex)
                open(found >= 0 ? found : select.selectedIndex)
            }
            return
        }
        const typing = key === ' ' && performance.now() - typedAt < TYPE_PAUSE
        if (key === 'ArrowDown' && !altKey) setActive(step(active, 1))
        else if (key === 'ArrowUp' && !altKey) setActive(step(active, -1))
        else if (key === 'Home') setActive(step(-1, 1))
        else if (key === 'End') setActive(step(last + 1, -1))
        else if (key === 'PageDown') setActive(step(active, 1, 10))
        else if (key === 'PageUp') setActive(step(active, -1, 10))
        else if (key === 'Enter' || (key === 'ArrowUp' && altKey) || (key === ' ' && !typing)) {
            if (key === ' ') swallowClick = true
            choose(active)
        } else if (key === 'Escape') {
            event.stopPropagation()
            close(true)
        } else if (key === 'Tab') {
            choose(active, false)
            return
        } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !altKey) {
            const found = find(key, active)
            if (found >= 0) setActive(found)
        } else return
        event.preventDefault()
    })
    button.addEventListener('keyup', (event) => {
        if (event.key === ' ') queueMicrotask(() => { swallowClick = false })
    })
    button.addEventListener('pointerdown', () => { swallowClick = false })
    button.addEventListener('blur', (event) => {
        swallowClick = false
        if (!list.contains(event.relatedTarget as Node | null)) close(false)
    })

    // Focus stays on the button, which owns the list through aria-activedescendant
    list.addEventListener('mousedown', (event) => { event.preventDefault() })
    // A finger dragging the list is scrolling, not pointing
    list.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return
        const node = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="option"]') : null
        const index = Number(node?.dataset['index'])
        if (node && index !== active && node.getAttribute('aria-disabled') !== 'true') setActive(index)
    })
    list.addEventListener('click', (event) => {
        const node = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="option"]') : null
        if (node) choose(Number(node.dataset['index']))
    })

    // A label focuses the select
    select.addEventListener('focus', () => { button.focus() })
    select.addEventListener('input', render)
    select.addEventListener('change', render)
    // Code that sets the value fires no event
    for (const [name, descriptor] of [['value', VALUE], ['selectedIndex', INDEX]] as const) {
        Object.defineProperty(select, name, {
            configurable: true,
            get: () => descriptor.get!.call(select),
            set: (next: unknown) => {
                descriptor.set!.call(select, next)
                render()
            },
        })
    }
    new MutationObserver(render).observe(select, { childList: true, subtree: true, attributes: true, characterData: true })
    render()
}

export const setupSelects = (scope: ParentNode): void => {
    for (const select of scope.querySelectorAll<HTMLSelectElement>('select.ui-select')) setupSelect(select)
}
