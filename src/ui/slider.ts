import { parseHex } from './color'
import { GAS_FRAMES, KNOBS, isKnobName, knobPicture, type KnobLook } from './knobs'
import { drawSprite, type Sprite } from './pixelArt'
import type { StarPainter } from './knobSet'

const DEFAULT_LIGHT = 0xfff4d6
// ms per loop of a strip at rate 1
const STRIP_TIME = 3600

// Cells; the moon at full Pixels outnumbers the knob's CSS px, so it scales down smoothly
const SMOOTH_FROM = 100

const stillness = matchMedia('(prefers-reduced-motion: reduce)')
const refreshers = new WeakMap<HTMLInputElement, () => void>()
const teardowns = new WeakMap<Element, () => void>()

/* Call after code sets a slider's value, min, max, or a data-* attribute its planet reads */
export const refreshSlider = (input: HTMLInputElement): void => refreshers.get(input)?.()

export interface StarWear {
    readonly colors: readonly number[]
    // Handed in, so each set of drawings loads only when needed
    readonly knobs: Pick<typeof import('./starKnobs'), 'STRIPS' | 'starKnobPicture' | 'stripRate'> & { readonly STAR_KNOBS: Readonly<Record<string, StarPainter>> }
}
let star: StarWear | null = null
const starSliders = new Set<() => void>()
/* null gives the data-star sliders back their planets */
export const wearStar = (next: StarWear | null): void => {
    star = next
    for (const refresh of starSliders) refresh()
}
/* Does nothing once other knobs are on, so two cards can trade places in either order */
export const takeOffStar = (knobs: StarWear['knobs'] | undefined): void => {
    if (star && star.knobs === knobs) wearStar(null)
}
/* fromStar turns the shown star's colors into the drawings' colors, in place of `colors` */
type RingWear = StarWear & { readonly fromStar?: (colors: readonly number[]) => readonly number[] }
const rings = new WeakMap<HTMLElement, RingWear>()
/* For sliders in one ring's card, since each ring has other colors; null gives them back to the star or the planets */
export const wearRing = (roots: Iterable<HTMLElement>, wear: RingWear | null): void => {
    for (const root of roots) {
        if (wear) rings.set(root, wear)
        else rings.delete(root)
        refreshSlider(root.querySelector('input')!)
    }
}

// A new palette repaints every star knob, so only the ones near the screen pay for it.
const enters = new WeakMap<Element, (near: boolean) => void>()
const watcher = typeof IntersectionObserver === 'undefined' ? null
    : new IntersectionObserver((entries) => { for (const { target, isIntersecting } of entries) enters.get(target)?.(isIntersecting) }, { rootMargin: '200px', scrollMargin: '200px' })

const spin = (canvas: HTMLCanvasElement): Animation => {
    const turn = canvas.animate(
        { objectPosition: ['0% 0', '100% 0'], easing: [`steps(${GAS_FRAMES}, jump-none)`, 'linear'] },
        { duration: STRIP_TIME, iterations: Infinity },
    )
    // Far from 0, because playing backward stops there.
    turn.currentTime = STRIP_TIME * 1e6
    return turn
}

/* data-planet's drawing reads data-light, data-variant, and data-seeded. wearStar swaps in data-star's and wearRing data-ring's (or data-star's).
   data-center fills from 0. A refresh rereads all. */
export const setupSlider = (root: HTMLElement): void => {
    const input = root.querySelector<HTMLInputElement>('input[type="range"]')
    const name = root.dataset['planet']
    if (!input || refreshers.has(input)) return
    const hasStar = 'star' in root.dataset || 'ring' in root.dataset
    if (name === undefined ? !hasStar : !isKnobName(name)) throw new Error(`Unknown planet knob: ${name}`)

    const knob = document.createElement('span')
    const canvas = document.createElement('canvas')
    knob.className = 'ui-knob'
    knob.setAttribute('aria-hidden', 'true')
    knob.append(canvas)
    root.append(knob)
    root.classList.add('is-live')

    let turn: Animation | null = null
    const play = (rate: number | null): void => {
        if (rate === null) {
            turn?.cancel()
            turn = null
            return
        }
        turn ??= spin(canvas)
        turn.playbackRate = rate
        if (stillness.matches || rate === 0) turn.pause()
        else turn.play()
    }
    let near = !hasStar || !watcher
    let drawn = ''
    const draw = (key: string, paint: () => Sprite): void => {
        if (key === drawn) return
        drawn = key
        const sprite = paint()
        root.style.setProperty('--knob', key.startsWith('star ') ? `${sprite.height / 8}rem` : '')
        canvas.classList.toggle('is-smooth', sprite.height > SMOOTH_FROM)
        drawSprite(canvas, sprite)
    }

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

        const ring = rings.get(root)
        const wear = ring ?? star
        const starName = ring ? root.dataset['ring'] ?? root.dataset['star'] : root.dataset['star']
        const paint = starName && wear?.knobs.STAR_KNOBS[starName]
        if (wear && paint) {
            const { knobs: { STRIPS, starKnobPicture, stripRate } } = wear
            const colors = star && ring?.fromStar ? ring.fromStar(star.colors) : wear.colors
            play(STRIPS.has(starName) ? stripRate(starName, value) : null)
            if (near) draw(`star ${starName} ${starKnobPicture(starName, { at, value, colors })}`, () => paint({ at, value, colors }))
            else if (!drawn.startsWith('star ')) {
                // Or its planet shows for a frame on the way in
                drawn = ''
                canvas.width = 0
            }
            return
        }
        const name = root.dataset['planet']
        play(name === 'gas' ? value : null)
        if (!isKnobName(name)) return
        const look: KnobLook = {
            at, value,
            light: parseHex(root.dataset['light'] ?? '') ?? DEFAULT_LIGHT,
            variant: Number(root.dataset['variant'] ?? 0),
            seeded: root.hasAttribute('data-seeded'),
        }
        draw(knobPicture(name, look), () => KNOBS[name](look))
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
    if (name === 'gas' || hasStar) stillness.addEventListener('change', refresh)
    if (hasStar) {
        starSliders.add(refresh)
        enters.set(root, (now) => { near = now; refresh() })
        watcher?.observe(root)
    }
    teardowns.set(root, () => {
        refreshers.delete(input)
        stillness.removeEventListener('change', refresh)
        starSliders.delete(refresh)
        enters.delete(root)
        watcher?.unobserve(root)
        play(null)
    })
    refresh()
}

export const setupSliders = (scope: ParentNode): void => {
    for (const root of scope.querySelectorAll<HTMLElement>('.ui-slider')) setupSlider(root)
}

/* Call before a card with sliders is removed for good */
export const teardownSliders = (scope: ParentNode): void => {
    for (const root of scope.querySelectorAll('.ui-slider')) teardowns.get(root)?.()
}
