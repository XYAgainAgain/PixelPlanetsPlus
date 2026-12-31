import { REAL_NAMES } from '../tsl/group/realNames'
import type { Body, RealId, System } from '../tsl/group/system'
import { PRESETS as DEAD_PRESETS } from '../tsl/deadStar/presets'
import { KINDS, type DeadStar } from '../tsl/deadStar/spec'
import { namedPreset } from '../tsl/star/choice'
import { modelOf } from '../tsl/star/family'
import { PRESETS } from '../tsl/star/presets'
import { readoutOf } from '../tsl/star/readout'
import type { Star } from '../tsl/star/spec'
import { setText } from '../ui/dom'
import type { StageScale } from './stageZoom'

export const LETTERS = ['A', 'B', 'C'] as const

/* A preset's name, or what kind of star it is */
const kindOf = ({ type, seed, choice }: Body): string => {
    const preset = type === 'star' ? namedPreset(PRESETS, choice) : namedPreset(DEAD_PRESETS, choice)
    if (preset) return preset.label
    const star = modelOf(type).rest(seed, choice)
    return type === 'star' ? readoutOf(star as Star, null).about.split(/[.,]/)[0]! : KINDS[(star as DeadStar).kind].label
}
export const nameOf = (body: Body, index: number, system: RealId | null): string => (system && REAL_NAMES[system].stars[index]) ?? kindOf(body)

interface StarPickerOptions {
    readonly group: () => System | null
    readonly system: () => RealId | null
    readonly selected: () => string
    /* Hex */
    readonly color: (id: string) => string
    readonly pick: (id: string) => void
}
/* One radio group: the arrow keys move the choice and the focus together */
export const setupStarPicker = (tabs: HTMLElement, { group, system, selected, color, pick }: StarPickerOptions) => {
    const root = Object.assign(document.createElement('div'), { id: 'star-picker', className: 'star-picker', ariaLabel: 'Star to edit', hidden: true })
    root.setAttribute('role', 'radiogroup')
    tabs.after(root)
    const buttons = LETTERS.map((letter) => {
        const button = Object.assign(document.createElement('button'), { type: 'button', className: 'star-pick' })
        button.setAttribute('role', 'radio')
        const [mark, name] = [document.createElement('span'), document.createElement('span')]
        mark.textContent = letter
        mark.className = 'star-pick-letter'
        name.className = 'star-pick-name'
        button.append(mark, name)
        button.addEventListener('click', () => { pick(button.dataset['star']!) })
        root.append(button)
        return { button, name }
    })
    root.addEventListener('keydown', (event) => {
        const shown = buttons.filter(({ button }) => !button.hidden)
        const from = shown.findIndex(({ button }) => button === document.activeElement)
        const to = { ArrowRight: from + 1, ArrowDown: from + 1, ArrowLeft: from - 1, ArrowUp: from - 1 }[event.key]
        if (to === undefined || from < 0 || event.ctrlKey || event.altKey || event.metaKey) return
        event.preventDefault()
        const { button } = shown.at(to % shown.length)!
        button.focus()
        button.click()
    })
    return {
        sync: (): void => {
            const now = group()
            root.hidden = !now
            if (!now) return
            const real = system()
            buttons.forEach(({ button, name }, i) => {
                const body = now.bodies[i]
                button.hidden = !body
                if (!body) return
                const [text, on] = [nameOf(body, i, real), body.id === selected()]
                button.dataset['star'] = body.id
                button.ariaChecked = String(on)
                button.tabIndex = on ? 0 : -1
                button.ariaLabel = `Star ${LETTERS[i]!}, ${text}`
                button.style.setProperty('--star', color(body.id))
                setText(name, text)
            })
        },
    }
}

// CSS px across one drawn dot, and dots between the star and the ring
const DOT = 3
const GAP = 3
const SHOWN = 1500
/* A ring over the stage, so no export can hold it */
export const createStarMark = (stage: HTMLElement, stillMotion: MediaQueryList) => {
    const canvas = Object.assign(document.createElement('canvas'), { className: 'star-mark', hidden: true, ariaHidden: 'true' })
    stage.append(canvas)
    const ink = canvas.getContext('2d')!
    let across = 0
    let fade: Animation | null = null
    const draw = (): void => {
        canvas.width = canvas.height = across
        const styles = getComputedStyle(canvas)
        const [light, dark] = [styles.getPropertyValue('--color-accent-bright'), styles.getPropertyValue('--color-void')]
        const middle = (across - 1) / 2
        for (let y = 0; y < across; y += 1) for (let x = 0; x < across; x += 1) {
            const past = middle - Math.hypot(x - middle, y - middle)
            if (past < -0.5 || past >= 1.5) continue
            ink.fillStyle = past < 0.5 ? dark : light
            ink.fillRect(x, y, 1, 1)
        }
    }
    return {
        showing: (): boolean => !canvas.hidden,
        /* The caller places it next */
        show: (): void => {
            fade?.cancel()
            canvas.hidden = false
            across = 0
            const shown = [{ opacity: 1 }, { opacity: 1, offset: 0.5 }]
            fade = canvas.animate([...shown, { opacity: stillMotion.matches ? 1 : 0 }], { duration: SHOWN })
            fade.onfinish = () => { canvas.hidden = true }
        },
        place: (spot: { readonly x: number, readonly y: number, readonly radius: number } | null, scale: StageScale): void => {
            if (!spot || !scale.x) return void (canvas.hidden = true)
            const next = 2 * (Math.ceil(spot.radius * scale.x / DOT) + GAP)
            if (next !== across) {
                across = next
                draw()
            }
            canvas.style.inlineSize = canvas.style.blockSize = `${across * DOT}px`
            canvas.style.translate = `${Math.round(stage.clientWidth / 2 + spot.x * scale.x - across * DOT / 2)}px ${Math.round(stage.clientHeight / 2 + spot.y * scale.y - across * DOT / 2)}px`
        },
    }
}
