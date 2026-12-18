import { parseHex } from './color'
import { GAS_FRAMES, KNOBS, isKnobName, knobPicture, type KnobLook } from './knobs'
import { drawSprite } from './pixelArt'

const DEFAULT_LIGHT = 0xfff4d6
// ms per gas turn at speed 1
const GAS_TURN = 3600

// Cells; the moon at full Pixels outnumbers the knob's CSS px, so it scales down smoothly
const SMOOTH_FROM = 100

const stillness = matchMedia('(prefers-reduced-motion: reduce)')
const refreshers = new WeakMap<HTMLInputElement, () => void>()

/* Call after code sets a slider's value, min, max, or a data-* attribute its planet reads */
export const refreshSlider = (input: HTMLInputElement): void => refreshers.get(input)?.()

const spin = (canvas: HTMLCanvasElement): Animation => {
    const turn = canvas.animate(
        { objectPosition: ['0% 0', '100% 0'], easing: [`steps(${GAS_FRAMES}, jump-none)`, 'linear'] },
        { duration: GAS_TURN, iterations: Infinity },
    )
    // Far from 0, because playing backward stops there.
    turn.currentTime = GAS_TURN * 1e6
    return turn
}

/* <div class="ui-slider" data-planet="…"><input type="range"></div>. data-center fills from 0 instead of the left end;
   data-light, data-variant, and data-seeded feed the planet. */
export const setupSlider = (root: HTMLElement): void => {
    const input = root.querySelector<HTMLInputElement>('input[type="range"]')
    const name = root.dataset['planet']
    if (!input || refreshers.has(input)) return
    if (!isKnobName(name)) throw new Error(`Unknown planet knob: ${name}`)

    const knob = document.createElement('span')
    const canvas = document.createElement('canvas')
    knob.className = 'ui-knob'
    knob.setAttribute('aria-hidden', 'true')
    knob.append(canvas)
    root.append(knob)
    root.classList.add('is-live')

    const turn = name === 'gas' ? spin(canvas) : null
    let drawn = ''

    const refresh = (): void => {
        const min = Number(input.min || 0)
        const max = Number(input.max || 100)
        const span = max - min || 1
        const value = input.valueAsNumber
        const at = (value - min) / span
        root.style.setProperty('--at', String(at))
        if (root.hasAttribute('data-center')) root.style.setProperty('--zero', String(Math.min(1, Math.max(0, -min / span))))
        const steps = span / Number(input.step || 1)
        if (steps <= 12) root.style.setProperty('--steps', String(steps))

        if (turn) {
            turn.playbackRate = value
            if (stillness.matches || value === 0) turn.pause()
            else turn.play()
        }
        const look: KnobLook = {
            at, value,
            light: parseHex(root.dataset['light'] ?? '') ?? DEFAULT_LIGHT,
            variant: Number(root.dataset['variant'] ?? 0),
            seeded: root.hasAttribute('data-seeded'),
        }
        const key = knobPicture(name, look)
        if (key === drawn) return
        drawn = key
        const sprite = KNOBS[name](look)
        canvas.classList.toggle('is-smooth', sprite.height > SMOOTH_FROM)
        drawSprite(canvas, sprite)
    }

    refreshers.set(input, refresh)
    input.addEventListener('input', refresh)
    // The slider's aria-valuetext already speaks each change.
    root.closest('.ui-field')?.querySelector('output')?.setAttribute('aria-live', 'off')
    // Firefox moves a step="any" range by 1 per key
    input.addEventListener('keydown', (event) => {
        if (input.step !== 'any' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
        const direction = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[event.key]
        if (!direction) return
        event.preventDefault()
        const min = Number(input.min || 0)
        const max = Number(input.max || 100)
        const unit = event.key.startsWith('Page') ? (max - min) / 10 : Math.max((max - min) / 100, 0.01)
        const next = Math.round(Math.min(max, Math.max(min, input.valueAsNumber + direction * unit)) * 1e4) / 1e4
        if (next === input.valueAsNumber) return
        input.value = String(next)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    // A slider removed from the page unsubscribes at the next change
    const onStillness = (): void => {
        if (root.isConnected) refresh()
        else stillness.removeEventListener('change', onStillness)
    }
    if (turn) stillness.addEventListener('change', onStillness)
    refresh()
}

export const setupSliders = (scope: ParentNode): void => {
    for (const root of scope.querySelectorAll<HTMLElement>('.ui-slider')) setupSlider(root)
}
