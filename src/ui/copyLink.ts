import { announce, part, placeBeside } from './dom'

export interface ShortCode {
    readonly code: string
    readonly link: string
}

export interface CopyLinkOptions {
    readonly button: HTMLButtonElement
    /* A popover="auto" note; each data-show="…" element lists the states it appears in */
    readonly note: HTMLElement
    /* May take a while, and fails with a message for the user. */
    readonly getLink: () => string | Promise<string>
    readonly getShortCode: (link: string) => Promise<ShortCode>
    /* False with no short-code service, which drops the Get a Short Code button */
    readonly shortCodes?: boolean
}

/* broken: no link could be made. refused: the browser blocked the clipboard, so the note shows the link instead. */
type NoteState = 'waiting' | 'copied' | 'refused' | 'broken' | 'working' | 'short' | 'short-refused' | 'failed' | 'failed-refused'

const FADE = 8000
// Long enough that a link that is ready at once shows no waiting note
const PATIENCE = 120
// Chromium can hold a copy open behind a permission prompt; after this long the note shows the link
const COPY_LIMIT = 1500

const copyByCommand = (text: string): boolean => {
    const box = document.createElement('textarea')
    box.value = text
    box.readOnly = true
    // iOS zooms in on a focused field with text under 16px
    box.style.cssText = 'position: fixed; inset: 0 auto auto 0; font-size: 16px; opacity: 0'
    document.body.append(box)
    const focused = document.activeElement
    try {
        box.select()
        box.setSelectionRange(0, text.length)
        return document.execCommand('copy')
    } catch {
        return false
    } finally {
        box.remove()
        if (focused instanceof HTMLElement) focused.focus()
    }
}

/* Resolves to whether the text reached the clipboard, and writes nothing once current() is false. Safari allows a slow copy only when the write starts inside the click. */
const copyWhenReady = async (text: Promise<string>, current: () => boolean): Promise<boolean> => {
    const blob = text.then((ready) => {
        if (!current()) throw new Error('A newer copy took over.')
        return new Blob([ready], { type: 'text/plain' })
    })
    // Keeps the browser from also logging the unused blob; a failed text is reported below
    blob.catch(() => {})
    try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
        return true
    } catch {
        const ready = await text
        if (!current()) return false
        try {
            await navigator.clipboard.writeText(ready)
            return true
        } catch {
            return current() && copyByCommand(ready)
        }
    }
}

/* Like copyWhenReady, but false when the browser sits on the copy; onLate runs if it then goes through after all. */
const copyOrGiveUp = async (text: Promise<string>, current: () => boolean, onLate: () => void): Promise<boolean> => {
    const copying = copyWhenReady(text, current)
    const limit = text.then(() => new Promise<null>((resolve) => { setTimeout(resolve, COPY_LIMIT, null) }))
    const copied = await Promise.race([copying, limit])
    if (copied !== null) return copied
    copying.then((late) => { if (late) onLate() }, () => {})
    return false
}

export const setupCopyLink = ({ button, note, getLink, getShortCode, shortCodes = true }: CopyLinkOptions): void => {
    const linkField = part(note, 'link', HTMLInputElement)
    const code = part(note, 'code', HTMLElement)
    const problem = part(note, 'problem', HTMLElement)
    const fallbackProblem = problem.textContent
    const reasons = note.querySelectorAll<HTMLElement>('[data-part="reason"]')
    const fallbackReason = reasons[0]?.textContent ?? ''
    const shorten = part(note, 'shorten', HTMLButtonElement)
    if (!shortCodes) shorten.remove()
    const stateful = note.querySelectorAll<HTMLElement>('[data-show]')
    let link = ''
    let linkCopied = false
    let fading = 0
    // Drops answers that arrive after a newer copy
    let run = 0
    // The press that owns the clipboard. Unlike run, closing the note leaves it alone.
    let press = 0
    let leftFocus = false
    let byKeyboard = false

    const close = (): void => { if (note.matches(':popover-open')) note.hidePopover() }
    const fadeLater = (): void => {
        clearTimeout(fading)
        const state = note.dataset['state']
        // A keyboard user still on the button is one Tab away from the note.
        if (note.matches(':hover') || note.contains(document.activeElement) || byKeyboard && document.activeElement === button) return
        if (state === 'copied' || state === 'short') fading = window.setTimeout(close, FADE)
    }

    const show = (state: NoteState): void => {
        const focused = document.activeElement
        const hadFocus = note.contains(focused)
        note.dataset['state'] = state
        button.toggleAttribute('data-copied', !state.endsWith('refused') && state !== 'broken' && state !== 'waiting')
        const spoken: string[] = []
        for (const element of stateful) {
            element.hidden = !element.dataset['show']?.split(' ').includes(state)
            if (!element.hidden && (element.tagName === 'P' || element === code)) spoken.push(element.textContent.trim())
        }
        if (!note.matches(':popover-open')) note.showPopover()
        placeBeside(note, button, 'below')
        // The button that was pressed is often one that this state hides.
        if (hadFocus && !focused?.checkVisibility()) part(note, 'close', HTMLButtonElement).focus()
        announce(spoken.join(' '))
        fadeLater()
    }

    button.addEventListener('click', async (event) => {
        if (button.ariaBusy === 'true') return
        button.ariaBusy = 'true'
        // Only a mouse or a finger gives a click a count.
        byKeyboard = event.detail === 0
        const mine = ++run
        const pressed = ++press
        const making = Promise.resolve().then(getLink)
        const waiting = window.setTimeout(() => { if (mine === run) show('waiting') }, PATIENCE)
        making.catch(() => {}).finally(() => { clearTimeout(waiting) })
        try {
            const copied = await copyOrGiveUp(making, () => pressed === press, () => {
                if (mine !== run) return
                linkCopied = true
                show('copied')
            })
            if (mine !== run) return
            link = await making
            linkCopied = copied
            linkField.value = link
            show(copied ? 'copied' : 'refused')
        } catch (error) {
            if (mine !== run) return
            problem.textContent = error instanceof Error && error.message ? error.message : fallbackProblem
            show('broken')
        } finally {
            button.ariaBusy = 'false'
        }
    })

    shorten.addEventListener('click', async () => {
        const mine = ++run
        const pressed = ++press
        show('working')
        const asking = Promise.resolve(link).then(getShortCode)
        try {
            const copied = await copyOrGiveUp(asking.then((short) => short.link), () => pressed === press, () => { if (mine === run) show('short') })
            if (mine !== run) return
            const short = await asking
            code.textContent = short.code
            linkField.value = short.link
            show(copied ? 'short' : 'short-refused')
        } catch (error) {
            if (mine !== run) return
            for (const reason of reasons) reason.textContent = error instanceof Error && error.message ? error.message : fallbackReason
            show(linkCopied ? 'failed' : 'failed-refused')
        }
    })

    linkField.addEventListener('focus', () => { linkField.select() })
    part(note, 'close', HTMLButtonElement).addEventListener('click', close)
    note.addEventListener('pointerenter', () => { clearTimeout(fading) })
    note.addEventListener('pointerleave', fadeLater)
    note.addEventListener('focusin', () => { clearTimeout(fading) })
    note.addEventListener('focusout', fadeLater)
    button.addEventListener('blur', fadeLater)
    // Unlike toggle, beforetoggle runs before the click that a dismissing press goes on to make.
    note.addEventListener('beforetoggle', (event) => {
        if (event.newState === 'open') return
        leftFocus = note.contains(document.activeElement)
        run++
    })
    note.addEventListener('toggle', (event) => {
        if (event.newState === 'open' || note.matches(':popover-open')) return
        clearTimeout(fading)
        button.removeAttribute('data-copied')
        if (leftFocus) button.focus()
    })
    const follow = (): void => { if (note.matches(':popover-open')) placeBeside(note, button, 'below') }
    addEventListener('resize', follow)
    addEventListener('scroll', follow, { capture: true, passive: true })
}
