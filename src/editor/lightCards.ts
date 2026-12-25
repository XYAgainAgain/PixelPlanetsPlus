import { MAX_LIGHTS, hundredths, type LightSource } from '../tsl/settings'
import type { ColorPicker } from '../ui/colorPicker'
import { part, setDescribed, setText } from '../ui/dom'
import { setAvailable } from '../ui/hint'
import { setupCard } from '../ui/sections'
import { setupSliders } from '../ui/slider'
import { paintSwatch } from '../ui/swatch'
import { $, moveSlider, type OnEdit } from './controls'

// id and locked never reach links or exports.
export interface EditorLight extends LightSource {
    readonly id: number
    readonly locked: boolean
}

export interface LightCardsOptions {
    readonly picker: ColorPicker
    readonly lights: () => readonly EditorLight[]
    readonly setLights: (lights: readonly EditorLight[]) => void
    readonly onStage: (position: readonly [number, number], axis: 0 | 1) => [number, number]
    readonly quickPicks: () => readonly string[]
    readonly ditherOff: () => boolean
    readonly onEdit: OnEdit
}

export interface LightCards {
    sync: (selfLit: boolean) => void
    setDragged: (id: number | null) => void
}

// Body widths per arrow press; y runs down.
const STEP = 0.01
const BIG_STEP = 0.1
const MOVES: Partial<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export const createLightCards = ({ picker, lights, setLights, onStage, quickPicks, ditherOff, onEdit }: LightCardsOptions): LightCards => {
    const cards = new Map<number, HTMLElement>()
    const createCard = (id: number): HTMLElement => {
        const card = ($<HTMLTemplateElement>('light-row').content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement
        const light = (): EditorLight | undefined => lights().find((candidate) => candidate.id === id)
        const change = (edit: Partial<EditorLight>): void => {
            setLights(lights().map((each) => each.id === id ? { ...each, ...edit } : each))
        }
        const field = (name: string): HTMLInputElement => part(card, name, HTMLInputElement)
        for (const name of ['intensity', 'focus', 'falloff']) {
            field(name).id = `light-${id}-${name}`
            part(card, `${name}-label`, HTMLLabelElement).htmlFor = field(name).id
            part(card, `${name}-value`, HTMLOutputElement).htmlFor.value = field(name).id
        }
        field('on').addEventListener('change', () => { change({ on: field('on').checked }) })
        field('intensity').addEventListener('input', () => { change({ intensity: hundredths(Number(field('intensity').value)) }) })
        field('focus').addEventListener('input', () => { change({ focus: Number(field('focus').value) }) })
        field('falloff').addEventListener('input', () => { change({ falloff: hundredths(Number(field('falloff').value)) }) })
        const swatch = part(card, 'color', HTMLButtonElement)
        const move = part(card, 'move', HTMLButtonElement)
        // The link is written once the move ends, since a held key repeats.
        let moving = false
        const settle = (): void => {
            if (!moving) return
            moving = false
            onEdit(true)
        }
        move.addEventListener('keydown', (event) => {
            const way = MOVES[event.key]
            const at = light()?.position
            if (!way || !at || event.ctrlKey || event.altKey || event.metaKey) return
            event.preventDefault()
            const step = event.shiftKey ? BIG_STEP : STEP
            moving = true
            // Only the pressed axis clamps, so an Up press never drags an offstage x back in.
            change({ position: onStage([at[0] + way[0] * step, at[1] + way[1] * step], way[0] === 0 ? 1 : 0) })
        })
        move.addEventListener('keyup', (event) => { if (MOVES[event.key]) settle() })
        move.addEventListener('blur', settle)
        part(card, 'lock', HTMLButtonElement).addEventListener('click', () => {
            const locking = !light()?.locked
            if (locking && swatch.ariaExpanded === 'true') picker.close()
            change({ locked: locking })
        })
        part(card, 'remove', HTMLButtonElement).addEventListener('click', () => {
            picker.close()
            setLights(lights().filter((each) => each.id !== id))
            onEdit(true)
            $('light-add').focus()
        })
        swatch.addEventListener('click', () => {
            picker.open(swatch, {
                title: `${card.ariaLabel} color`, color: swatch.value, reset: '#ffffff', quickPicks: quickPicks(),
                onChange: (color) => { change({ color }) },
                onCommit: () => { onEdit(true) },
            })
        })
        card.addEventListener('change', () => { onEdit(true) })
        part(card, 'body', HTMLElement).id = `light-${id}-body`
        part(card, 'toggle', HTMLButtonElement).setAttribute('aria-controls', `light-${id}-body`)
        part(card, 'locked', HTMLElement).id = `light-${id}-locked`
        part(card, 'dither-hint', HTMLElement).id = `light-${id}-dither-hint`
        setupCard(card)
        setupSliders(card)
        return card
    }

    const sync = (selfLit: boolean): void => {
        const current = lights()
        for (const [id, card] of cards) {
            if (current.some((light) => light.id === id)) continue
            card.remove()
            cards.delete(id)
        }
        current.forEach((light, index) => {
            let card = cards.get(light.id)
            if (!card) {
                card = createCard(light.id)
                cards.set(light.id, card)
                $('light-rows').append(card)
            }
            const name = `Light ${index + 1}`
            card.ariaLabel = name
            const on = part(card, 'on', HTMLInputElement)
            const lock = part(card, 'lock', HTMLButtonElement)
            const remove = part(card, 'remove', HTMLButtonElement)
            const move = part(card, 'move', HTMLButtonElement)
            setText(part(card, 'name', HTMLElement), name)
            on.ariaLabel = `${name} power`
            lock.ariaLabel = `Lock ${name}`
            move.ariaLabel = `Move ${name}`
            remove.ariaLabel = `Remove ${name}`
            on.checked = light.on
            lock.ariaPressed = String(light.locked)
            const locked = part(card, 'locked', HTMLElement)
            locked.hidden = !light.locked
            const swatch = part(card, 'color', HTMLButtonElement)
            swatch.value = light.color
            paintSwatch(swatch, `${name} color`, light.color)
            card.style.setProperty('--led', light.on ? light.color : 'var(--color-ink-dim)')
            const readouts = [['intensity', light.intensity.toFixed(2)], ['focus', String(light.focus)], ['falloff', light.falloff.toFixed(2)]] as const
            for (const [field, text] of readouts) {
                const input = part(card, field, HTMLInputElement)
                const slider = input.parentElement!
                slider.dataset['light'] = light.color
                slider.dataset['variant'] = String(index)
                moveSlider(input, light[field])
                input.setAttribute('aria-valuetext', text)
                part(card, `${field}-value`, HTMLOutputElement).textContent = text
            }
            for (const control of [on, swatch, move, ...readouts.map(([field]) => part(card, field, HTMLInputElement)), remove]) {
                control.disabled = light.locked
                setDescribed(control, locked.id, light.locked)
            }
            const ditherHint = part(card, 'dither-hint', HTMLElement)
            ditherHint.hidden = !ditherOff()
            setDescribed(part(card, 'focus', HTMLInputElement), ditherHint.id, !ditherHint.hidden)
        })
        setAvailable($<HTMLFieldSetElement>('light-controls'), $('light-hint'), !selfLit)
        $('light-help').hidden = selfLit
        $('light-count').textContent = `${current.length}/${MAX_LIGHTS}`
        $<HTMLButtonElement>('light-add').disabled = current.length >= MAX_LIGHTS
    }

    return {
        sync,
        setDragged: (dragged) => {
            for (const [id, card] of cards) card.toggleAttribute('data-dragging', id === dragged)
        },
    }
}
