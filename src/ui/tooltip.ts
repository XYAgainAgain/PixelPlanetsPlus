import { announce, placeBeside, setDescribed } from './dom'
import { TIPS } from './tips'

const LINGER = 120

/* [data-tip] elements show on hover and keyboard focus; a .ui-tip button shows on click or tap */
export const setupTooltips = (): void => {
    const bubble = document.createElement('div')
    bubble.id = 'ui-tooltip'
    bubble.className = 'ui-tooltip'
    bubble.popover = 'manual'
    bubble.setAttribute('role', 'tooltip')
    document.body.append(bubble)
    // Pressing the tip must not take focus; that would close it before the click
    bubble.addEventListener('mousedown', (event) => { event.preventDefault() })

    let owner: HTMLElement | null = null
    // Opened by click, tap, or keyboard, so it stays when the pointer leaves
    let held = false
    // Opened by a press on a .ui-tip button, so the next press closes it
    let pinned = false
    // A pressed button gets no tip until the pointer or the focus goes elsewhere.
    let pressed: HTMLElement | null = null
    let byKeyboard = false
    let leaving = 0

    const place = (): void => {
        if (!owner) return
        const { side, arrow } = placeBeside(bubble, owner, 'above')
        bubble.dataset['side'] = side
        bubble.style.setProperty('--arrow', `${arrow}px`)
    }

    const expand = (target: HTMLElement, expanded: boolean): void => {
        if (target.matches('.ui-tip')) target.ariaExpanded = String(expanded)
    }

    const hide = (): void => {
        clearTimeout(leaving)
        if (owner) {
            setDescribed(owner, bubble.id, false)
            expand(owner, false)
        }
        owner = null
        held = false
        pinned = false
        if (bubble.matches(':popover-open')) bubble.hidePopover()
    }

    /* False when it has no tip */
    const own = (target: HTMLElement): boolean => {
        clearTimeout(leaving)
        if (owner === target) return true
        hide()
        const text = TIPS[target.dataset['tip'] ?? '']
        if (!text) return false
        owner = target
        bubble.textContent = 'star' in document.body.dataset ? text.replace(/\bplanet\b/g, 'star') : text
        setDescribed(target, bubble.id, true)
        expand(target, true)
        return true
    }

    const pop = (): void => {
        if (!owner || bubble.matches(':popover-open')) return
        bubble.showPopover()
        place()
    }

    const show = (target: HTMLElement): void => {
        if (own(target)) pop()
    }

    for (const tip of document.querySelectorAll<HTMLElement>('.ui-tip')) expand(tip, false)

    const tipAt = (event: Event): HTMLElement | null =>
        event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null

    document.addEventListener('pointerover', (event) => {
        // A theme sweep's overlay would read as leaving the pressed theme button
        if (event.pointerType === 'touch' || 'themeSweep' in document.documentElement.dataset) return
        if (event.target === bubble) return clearTimeout(leaving)
        const target = tipAt(event)
        if (target !== pressed) pressed = null
        if (target && !pressed) return show(target)
        if (owner && !held) {
            clearTimeout(leaving)
            leaving = window.setTimeout(hide, LINGER)
        }
    })
    document.documentElement.addEventListener('pointerleave', () => { if (!held) hide() })

    document.addEventListener('focusin', (event) => {
        const target = tipAt(event)
        if (target !== pressed) pressed = null
        if (target?.matches('.ui-tip') && !target.ariaExpanded) expand(target, false)
        if (!target || pressed || !byKeyboard || !own(target)) return
        held = true
        // Browsers refuse to show a popover while another is still closing and moving focus
        setTimeout(() => {
            if (owner !== target) return
            if (document.activeElement === target) pop()
            else hide()
        })
    })
    document.addEventListener('focusout', ({ target }) => {
        setTimeout(() => { if (target === owner) hide() })
    })

    // iOS sends no click for a tap on plain content.
    document.addEventListener('pointerdown', ({ target }) => {
        byKeyboard = false
        if (held && target instanceof Node && !owner?.contains(target) && !bubble.contains(target)) hide()
    })

    document.addEventListener('click', (event) => {
        if (event.target === bubble) {
            // A hover tip can lie over other controls, such as the tabs; the press goes to what it covers
            const wasHeld = held
            hide()
            if (wasHeld) return
            const under = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('button, a, input, select, summary')
            under?.focus()
            under?.click()
            return
        }
        const target = tipAt(event)
        if (!target?.matches('.ui-tip')) {
            pressed = target
            return hide()
        }
        // Inside a label or a summary, the click would also work the control.
        event.preventDefault()
        if (owner === target && pinned) return hide()
        show(target)
        held = true
        pinned = true
        // Touch screen readers settle focus before the tip exists, so aria-describedby goes unread.
        announce(bubble.textContent)
    })
    document.addEventListener('keydown', (event) => {
        byKeyboard = true
        if (event.key !== 'Escape' || !owner) return
        hide()
        // Otherwise the same press also closes the dialog or popover around the tip.
        event.preventDefault()
        event.stopPropagation()
    }, true)

    const follow = (): void => {
        if (!owner) return
        const { top, bottom } = owner.getBoundingClientRect()
        if (bottom < 0 || top > innerHeight || !owner.checkVisibility()) hide()
        else place()
    }
    addEventListener('scroll', follow, { capture: true, passive: true })
    addEventListener('resize', follow)
}
