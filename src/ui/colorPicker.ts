import { clamp, fromHsv, inkOn, pack, parseHex, toHex, toHsv, type Hsv } from './color'
import { part, placeBeside } from './dom'
import { drawSprite, createSprite, setCell } from './pixelArt'
import { refreshSlider, setupSlider } from './slider'
import { paintSwatch } from './swatch'

export interface PickRequest {
    readonly title: string
    readonly color: string
    /* Where Reset goes back to; null hides it */
    readonly reset: string | null
    readonly quickPicks: readonly string[]
    /* #rrggbb, on every move */
    readonly onChange: (hex: string) => void
    /* After onChange, once a press, key, or typed color finishes */
    readonly onCommit?: () => void
}

export interface ColorPicker {
    /* Closes it instead when this trigger already has it open */
    open: (trigger: HTMLElement, request: PickRequest) => void
    /* Also drops a color still being sampled; closing by a press elsewhere does not */
    close: () => void
}

// Missing from TypeScript's DOM lib
interface EyeDropperApi {
    readonly EyeDropper?: new () => { open: () => Promise<{ readonly sRGBHex: string }> }
}

const FIELD_COLUMNS = 16
const FIELD_ROWS = 10

export const setupColorPicker = (root: HTMLElement): ColorPicker => {
    const title = part(root, 'title', HTMLElement)
    const field = part(root, 'field', HTMLElement)
    const canvas = part(root, 'shades', HTMLCanvasElement)
    const hue = part(root, 'hue', HTMLInputElement)
    const before = part(root, 'before', HTMLButtonElement)
    const after = part(root, 'after', HTMLElement)
    const hex = part(root, 'hex', HTMLInputElement)
    const reset = part(root, 'reset', HTMLButtonElement)
    const dropper = part(root, 'eyedropper', HTMLButtonElement)
    const quick = part(root, 'quick', HTMLElement)

    let session: { readonly trigger: HTMLElement, readonly request: PickRequest } | null = null
    let color: Hsv = { h: 0, s: 0, v: 1 }
    let current = '#ffffff'
    let resetTo: string | null = null
    let paintedHue = NaN
    let leftFocus = false
    let uncommitted = false
    // Names the sampling whose color still counts
    let sampling = 0
    // The click that follows a light-dismissing press on the same button must not reopen the picker
    let dismissedBy: HTMLElement | null = null

    if (hue.parentElement) setupSlider(hue.parentElement)

    const paintField = (): void => {
        if (color.h === paintedHue) return
        paintedHue = color.h
        const shades = createSprite(FIELD_COLUMNS, FIELD_ROWS)
        for (let row = 0; row < FIELD_ROWS; row++) {
            for (let column = 0; column < FIELD_COLUMNS; column++) {
                setCell(shades, column, row, fromHsv({ h: color.h, s: column / (FIELD_COLUMNS - 1), v: 1 - row / (FIELD_ROWS - 1) }))
            }
        }
        drawSprite(canvas, shades)
    }

    const show = (): void => {
        paintField()
        field.style.setProperty('--x', String(color.s))
        field.style.setProperty('--y', String(1 - color.v))
        field.style.setProperty('--picked', current)
        const saturation = Math.round(color.s * 100)
        field.setAttribute('aria-valuenow', String(saturation))
        field.setAttribute('aria-valuetext', `Saturation ${saturation}%, brightness ${Math.round(color.v * 100)}%, ${current}`)
        hue.value = String(Math.round(color.h))
        refreshSlider(hue)
        after.style.background = current
        after.style.color = inkOn(parseHex(current) ?? 0)
        if (document.activeElement !== hex) hex.value = current
        reset.disabled = current === resetTo
    }

    const change = (next: string): void => {
        if (next === current) return
        current = next
        uncommitted = true
        session?.request.onChange(current)
    }

    const useHsv = (next: Partial<Hsv>): void => {
        color = { ...color, ...next }
        change(toHex(fromHsv(color)))
        show()
    }

    const useHex = (text: string): boolean => {
        const parsed = parseHex(text)
        if (parsed === null) return false
        color = toHsv(parsed, color.h)
        change(toHex(parsed))
        show()
        return true
    }

    const place = (): void => {
        if (!session) return
        // A light's swatch can be removed while its picker is open
        if (session.trigger.isConnected) placeBeside(root, session.trigger, 'below')
        else root.hidePopover()
    }

    const commit = (): void => {
        if (!uncommitted) return
        uncommitted = false
        session?.request.onCommit?.()
    }
    for (const type of ['pointerup', 'pointercancel', 'keyup', 'change', 'click']) root.addEventListener(type, commit)

    const pickAt = (event: PointerEvent): void => {
        const box = field.getBoundingClientRect()
        if (box.width === 0 || box.height === 0) return
        useHsv({
            s: clamp((event.clientX - box.left) / box.width, 0, 1),
            v: 1 - clamp((event.clientY - box.top) / box.height, 0, 1),
        })
    }
    field.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        field.setPointerCapture(event.pointerId)
        field.focus()
        pickAt(event)
    })
    field.addEventListener('pointermove', (event) => { if (field.hasPointerCapture(event.pointerId)) pickAt(event) })
    field.addEventListener('keydown', (event) => {
        const step = event.shiftKey ? 0.1 : 0.02
        const next: Partial<Hsv> | undefined = {
            ArrowRight: { s: color.s + step }, ArrowLeft: { s: color.s - step },
            ArrowUp: { v: color.v + step }, ArrowDown: { v: color.v - step },
            Home: { s: 0 }, End: { s: 1 }, PageUp: { v: 1 }, PageDown: { v: 0 },
        }[event.key]
        if (!next) return
        event.preventDefault()
        useHsv({ s: clamp(next.s ?? color.s, 0, 1), v: clamp(next.v ?? color.v, 0, 1) })
    })

    hue.addEventListener('input', () => { useHsv({ h: hue.valueAsNumber }) })
    // A three-digit color waits for change, since typing it starts six
    hex.addEventListener('input', () => { if (/^#?[0-9a-f]{6}$/i.test(hex.value.trim())) useHex(hex.value) })
    hex.addEventListener('change', () => {
        useHex(hex.value)
        hex.value = current
    })
    before.addEventListener('click', () => { if (session) useHex(session.request.color) })
    reset.addEventListener('click', () => {
        if (resetTo) useHex(resetTo)
        // Reset disables here, which drops focus
        field.focus()
    })
    quick.addEventListener('click', (event) => {
        const picked = event.target instanceof HTMLElement ? event.target.dataset['color'] : undefined
        if (picked) useHex(picked)
    })

    const { EyeDropper } = window as EyeDropperApi
    dropper.hidden = !EyeDropper
    dropper.addEventListener('click', () => {
        const asker = session
        if (!EyeDropper || !asker) return
        const mine = ++sampling
        new EyeDropper().open().then(({ sRGBHex }) => {
            if (mine !== sampling) return
            // Some browsers answer rgb(…)
            const [r, g, b] = sRGBHex.startsWith('rgb') ? sRGBHex.match(/\d+/g)?.map(Number) ?? [] : []
            const packed = r !== undefined && g !== undefined && b !== undefined ? pack(r, g, b) : parseHex(sRGBHex)
            if (packed === null) return
            const sampled = toHex(packed)
            // Sampling outside the picker can dismiss it; the color still belongs to the asker
            if (session === asker) {
                useHex(sampled)
                commit()
            } else if (!session) {
                asker.request.onChange(sampled)
                asker.request.onCommit?.()
            }
        }, () => { /* canceled */ })
    })

    part(root, 'close', HTMLButtonElement).addEventListener('click', () => { root.hidePopover() })

    document.addEventListener('pointerdown', (event) => {
        const trigger = session?.trigger
        dismissedBy = trigger && event.target instanceof Node && trigger.contains(event.target) ? trigger : null
    }, true)
    document.addEventListener('keydown', () => { dismissedBy = null }, true)
    // A press dragged off the button never clicks it.
    document.addEventListener('pointerup', () => { setTimeout(() => { dismissedBy = null }, 400) }, true)

    // Tab wraps inside, so Escape can always hand the focus back to the swatch
    root.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return
        const stops = Array.from(root.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]'))
            .filter((stop) => !stop.matches(':disabled') && stop.checkVisibility())
        const [edge, wrapTo] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]]
        if (!wrapTo || document.activeElement !== edge) return
        event.preventDefault()
        wrapTo.focus()
    })

    root.addEventListener('beforetoggle', (event) => {
        if (event.newState === 'open') return
        commit()
        leftFocus = root.contains(document.activeElement)
    })
    root.addEventListener('toggle', (event) => {
        if (event.newState === 'open' || root.matches(':popover-open') || !session) return
        const { trigger } = session
        session = null
        trigger.setAttribute('aria-expanded', 'false')
        // A trigger whose panel was just hidden or disabled cannot take focus
        if (leftFocus && trigger.isConnected && trigger.getClientRects().length > 0 && !trigger.matches(':disabled')) trigger.focus()
    })
    addEventListener('resize', place)
    addEventListener('scroll', (event) => { if (event.target !== root) place() }, { capture: true, passive: true })

    return {
        open: (trigger, request) => {
            const isOpen = session?.trigger === trigger && root.matches(':popover-open')
            if (isOpen) root.hidePopover()
            if (isOpen || dismissedBy === trigger) {
                dismissedBy = null
                return
            }
            const opening = parseHex(request.color) ?? 0xffffff
            // Reached by keyboard while another swatch has the picker open
            commit()
            session?.trigger.setAttribute('aria-expanded', 'false')
            session = { trigger, request }
            sampling++
            current = toHex(opening)
            color = toHsv(opening)
            title.textContent = request.title
            before.style.background = current
            before.style.color = inkOn(opening)
            const resetColor = parseHex(request.reset ?? '')
            resetTo = resetColor === null ? null : toHex(resetColor)
            reset.hidden = resetTo === null

            const picks = [...new Set(request.quickPicks)]
            quick.hidden = picks.length === 0
            part(quick, 'picks', HTMLElement).replaceChildren(...picks.map((pick) => {
                const button = document.createElement('button')
                button.type = 'button'
                button.className = 'ui-swatch ui-swatch--sm'
                button.dataset['color'] = pick
                paintSwatch(button, 'Use', pick)
                return button
            }))

            trigger.setAttribute('aria-expanded', 'true')
            if (!root.matches(':popover-open')) root.showPopover()
            hex.value = current
            show()
            place()
            field.focus()
        },
        close: () => {
            sampling++
            if (root.matches(':popover-open')) root.hidePopover()
        },
    }
}
