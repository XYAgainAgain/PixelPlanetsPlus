import type { PaletteController } from '../paletteSystem'
import { HELD_IDS, kelvinRange, starOf, type HeldId, type StarChoice } from '../tsl/star/choice'
import { snap, type StarCard, type StarLocks } from '../tsl/star/follow'
import { LOOKS, type LookId } from '../tsl/star/looks/spec'
import { PRESETS } from '../tsl/star/presets'
import { readoutOf } from '../tsl/star/readout'
import { CORONAS, KINDS, KIND_IDS, KNOBS, LUMINOSITY_RANGE, MIX_RANGE, luminosityClassAt, type ColorMode, type CoronaStyle, type KindChoice, type Star } from '../tsl/star/spec'
import { parseHex } from '../ui/color'
import { setAvailable } from '../ui/hint'
import { setupSelects } from '../ui/select'
import { setupSliders, wearStar, type StarWear } from '../ui/slider'
import { $, amount, fieldMarkup, moveSlider, percent, showReadout, signed } from './controls'
import { createSectionLock } from './sectionLock'

type Range = readonly [number, number, number]
type Read = (value: number) => string
const minus = (text: string): string => text.replace('-', '−')
const radii: Read = (v) => `${v.toFixed(2)} radii`
const seconds: Read = (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} s`
const READ: Record<HeldId, Read> = {
    threads: (v) => (Math.abs(v) < 0.005 ? 'None' : `${percent(Math.abs(v))} ${v < 0 ? 'dark' : 'bright'}`),
    contrast: percent, patches: percent, limb: percent, hatch: percent, squash: percent, poles: percent, strength: percent,
    warmth: (v) => minus(signed(Math.round(v * 100))),
    outline: (v) => (v ? `${(v * 100).toFixed(1)}%` : 'Round'),
    reach: radii,
    activity: amount,
    flares: (v) => `${v.toFixed(2)}×`,
    rotation: (v) => (Math.abs(v) < 0.05 ? 'Still' : `${v < 0 ? '↻' : '↺'} ${seconds(60 / Math.abs(v))} a turn`),
    churn: (v) => (v ? `${v.toFixed(1)} a minute` : 'Still'),
    pulse: amount,
}
const HEAT_STEPS = 500
const ROUND = [100, 50, 20, 10, 5, 2, 1] as const
/* The roundest kelvin that moves with every slider step */
const kelvinAt = ([low, high]: Range, at: number): number => {
    const ratio = (high / low) ** (1 / HEAT_STEPS)
    const kelvin = low * ratio ** at
    const step = ROUND.find((size) => size <= kelvin * (ratio - 1) * 0.9) ?? 1
    return Math.min(high, Math.max(low, Math.round(kelvin / step) * step))
}

/* follow keeps only hand-picked colors, keep holds them all, reset takes the class's */
export type Repaint = 'follow' | 'keep' | 'reset'
// Every type's sliders, where a star adds only a reset button
const SHARED = ['scale', 'detail', 'tilt', 'tip', 'pivot'] as const
type SharedId = typeof SHARED[number]

export interface StarControlsOptions {
    readonly choice: () => StarChoice
    readonly seed: () => number
    readonly locked: StarLocks
    readonly palette: () => PaletteController
    readonly set: (part: Partial<StarChoice>, settled: boolean, colors?: Repaint) => void
    readonly applyPreset: (id: string | null) => void
    readonly moved: (id: SharedId) => boolean
    readonly release: (id: SharedId) => void
    readonly erupt: () => void
    readonly onLock: () => void
}

export interface StarControls {
    sync: (shown: boolean) => void
    refresh: () => void
    /* Answers for the Star and Corona cards; false for the rest */
    locked: (card: StarCard) => boolean
    unlock: () => void
}

export const setupStarControls = (options: StarControlsOptions): StarControls => {
    const { choice, set } = options
    const shows: ((star: Star, choice: StarChoice) => void)[] = []

    const resetButton = (label: string, reset: () => void, control: HTMLElement): HTMLButtonElement => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'ui-btn ui-btn--sm ui-btn--icon invisible'
        button.ariaLabel = `Reset ${label}`
        button.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#icon-reset"></use></svg>'
        // The button goes away with the edit it undoes.
        button.addEventListener('click', () => { reset(); control.focus() })
        return button
    }
    // Invisible, not hidden, so a row keeps its height under a drag
    const offer = (button: HTMLElement, moved: boolean): void => { button.classList.toggle('invisible', !moved) }

    const field = (into: string, id: string, label: string, control: string): HTMLElement => {
        $(into).insertAdjacentHTML('beforeend', fieldMarkup(id, label, control))
        return $(into).lastElementChild as HTMLElement
    }
    interface SliderSpec {
        readonly range: Range
        readonly read: (star: Star, choice: StarChoice) => { readonly value: number, readonly text: string, readonly held?: boolean, readonly idle?: string | null }
        readonly input: (value: number) => void
        readonly reset?: () => void
        readonly card?: StarCard
    }
    const slider = (into: string, id: string, label: string, { range: [low, high, step], read, input: edit, reset, card }: SliderSpec): void => {
        const steps = (high - low) / step
        const root = field(into, id, label, `<div class="ui-slider" data-star="${id.replace(/^star-/, '').replace('kelvin', 'temperature')}"${low < 0 ? ' data-center' : ''}${steps <= 12 ? ' data-notches' : ''}>
            <input id="${id}" type="range" min="${low}" max="${high}" step="${step}" autocomplete="off"></div>`)
        const input = $<HTMLInputElement>(id)
        const end = root.querySelector('.ui-row-end')!
        const button = reset && resetButton(label, reset, input)
        if (button) end.append(button)
        end.insertAdjacentHTML('beforeend', `<output id="${id}-value" class="ui-readout" for="${id}"></output>`)
        setupSliders(root)
        input.addEventListener('input', () => { edit(snap(input.valueAsNumber, [low, high, step])) })
        for (const type of ['change', 'pointerup']) input.addEventListener(type, () => { set({}, true) })
        shows.push((star, now) => {
            const { value, text, held = false, idle } = read(star, now)
            moveSlider(input, value)
            showReadout(input, text)
            if (text[0] === '↺' || text[0] === '↻') input.ariaValueText = `${text.slice(2)}, ${text[0] === '↺' ? 'counterclockwise' : 'clockwise'}`
            if (button) offer(button, held)
            if (idle === undefined || options.locked(card!)) return
            const hint = $(`${id}-hint`)
            hint.textContent = idle
            setAvailable(input, hint, idle === null)
        })
    }
    type Item = readonly [value: string, text: string, group?: string]
    const select = (into: string, id: string, label: string, items: readonly Item[], change: (value: string) => void,
        read: (star: Star, choice: StarChoice) => { readonly value: string, readonly held?: boolean, readonly first?: string }, reset?: () => void): void => {
        const root = field(into, id, label, `<select id="${id}" class="ui-select" autocomplete="off"></select>`)
        const menu = $<HTMLSelectElement>(id)
        for (const [value, text, group] of items) {
            let list: HTMLElement = menu
            if (group) {
                list = menu.lastElementChild as HTMLElement
                if (!(list instanceof HTMLOptGroupElement) || list.label !== group) {
                    list = Object.assign(document.createElement('optgroup'), { label: group })
                    menu.append(list)
                }
            }
            list.append(new Option(text, value))
        }
        const button = reset && resetButton(label, reset, menu)
        if (button) root.querySelector('.ui-row-end')!.append(button)
        setupSelects(root)
        menu.addEventListener('change', () => { change(menu.value) })
        shows.push((star, now) => {
            const { value, held = false, first } = read(star, now)
            if (first) menu.options[0]!.text = first
            menu.value = value
            if (button) offer(button, held)
        })
    }

    const layerOf = ({ preset }: StarChoice) => PRESETS.find(({ id }) => id === preset)
    /* A hand-set class drops the preset's name but keeps its other values */
    const presetOf = (now: StarChoice) => (now.kind === 'seeded' && now.kelvin === null && now.luminosity === null && layerOf(now)) || null

    select('star-class', 'star-preset', 'Preset', [['', 'None'], ...PRESETS.map(({ id, label, group }) => [id, label, group] as const)],
        (id) => { options.applyPreset(id || null) }, (_, now) => ({ value: presetOf(now)?.id ?? '' }))
    select('star-class', 'star-kind', 'Kind', [['seeded', 'Seeded'], ...KIND_IDS.map((id) => [id, KINDS[id].label] as const)],
        (kind) => { set({ kind: kind as KindChoice, preset: null }, true) },
        (_, now) => ({ value: now.kind === 'seeded' ? layerOf(now)?.settings.kind ?? 'seeded' : now.kind }))
    const heat = (): Range => kelvinRange(options.seed(), choice())
    slider('star-class', 'star-kelvin', 'Temperature', {
        range: [0, HEAT_STEPS, 1],
        read: ({ kelvin }, now) => {
            const [low, high] = heat()
            return { value: Math.round(Math.log(kelvin / low) / Math.log(high / low) * HEAT_STEPS), text: `${kelvin.toLocaleString('en-US')} K`, held: now.kelvin !== null }
        },
        input: (at) => { set({ kelvin: kelvinAt(heat(), at) }, false) }, reset: () => { set({ kelvin: null }, true) },
    })
    slider('star-class', 'star-luminosity', 'Luminosity', {
        range: LUMINOSITY_RANGE, card: 'star',
        read: ({ kind, luminosity }, now) => kind === 'normal'
            ? { value: luminosity, text: luminosityClassAt(luminosity), held: now.luminosity !== null, idle: null }
            : { value: luminosity, text: 'Fixed', idle: `${KINDS[kind].label} sets its luminosity` },
        input: (luminosity) => { set({ luminosity }, false) }, reset: () => { set({ luminosity: null }, true) },
    })
    select('star-class', 'star-color', 'Color', [['seeded', 'Seeded'], ['vivid', 'By Temperature'], ['impossible', 'Impossible']],
        (color) => { set({ color: color as ColorMode, trueColor: false }, true, 'reset') }, (_, now) => ({ value: now.color, first: layerOf(now) ? 'Preset' : 'Seeded' }))
    const trueColor = $<HTMLInputElement>('star-true-color')
    trueColor.addEventListener('change', () => { set({ trueColor: trueColor.checked, color: trueColor.checked ? 'vivid' : 'seeded' }, true, 'reset') })

    const looks = LOOKS.map(({ id, label }) => [id, label] as const)
    select('star-surface', 'star-look', 'Look', [['', 'By Kind'], ...looks], (look) => { set({ look: (look || null) as LookId | null }, true) },
        (_, now) => ({ value: now.look ?? '', first: layerOf(now)?.look?.first ? 'Preset' : 'By Kind' }))
    select('star-surface', 'star-second', 'Second Look', [['', 'None'], ...looks],
        (second) => { set({ second: (second || null) as LookId | null, ...(second && !choice().mix && { mix: 0.5 }) }, true) }, (_, now) => ({ value: now.second ?? '' }))
    slider('star-surface', 'star-mix', 'Mix', {
        range: MIX_RANGE, card: 'surface',
        read: (_, { mix, second }) => ({ value: mix, text: percent(mix), idle: second ? null : 'Pick a second look to blend in' }),
        input: (mix) => { set({ mix }, false) },
    })
    select('star-corona-fields', 'star-corona', 'Corona', CORONAS.map((id) => [id, id] as const), (corona) => { set({ corona: corona as CoronaStyle }, true) },
        ({ corona }, now) => ({ value: corona, held: now.corona !== null }), () => { set({ corona: null }, true) })

    const without = <T extends object>(held: T, id: keyof T): T => {
        const { [id]: _, ...rest } = held
        return rest as T
    }
    const CARDS = { surface: 'star-surface', corona: 'star-corona-fields', motion: 'star-motion' } as const
    for (const id of HELD_IDS) {
        const { label, group, range } = KNOBS[id]
        slider(CARDS[group], `star-${id}`, label, {
            range, read: ({ knobs }, { held }) => ({ value: knobs[id], text: READ[id](knobs[id]), held: held[id] !== undefined }),
            input: (value) => { set({ held: { ...choice().held, [id]: value } }, false) }, reset: () => { set({ held: without(choice().held, id) }, true) },
        })
    }

    $('star-erupt').addEventListener('click', options.erupt)

    for (const id of SHARED) {
        const output = $(`${id}-value`)
        const end = document.createElement('span')
        end.className = 'ui-row-end'
        const button = resetButton(id[0]!.toUpperCase() + id.slice(1), () => { options.release(id) }, $(id))
        button.dataset['for'] = 'star'
        button.hidden = true
        output.before(end)
        end.append(button, output)
        shows.push(() => { offer(button, options.moved(id)) })
    }

    const locks = (['star', 'corona'] as const).map((card) => [card, createSectionLock($(`sec-${card}`), options.onLock)] as const)
    const line = $('star-line')
    const about = $('star-about')
    const only = document.querySelectorAll<HTMLElement>('[data-for]')
    let drawings: StarWear['knobs'] | null = null
    let isShown = false
    let worn = ''

    const refresh = (): void => {
        if (!isShown) return
        const now = choice()
        const { palette } = options
        const colors = palette().colors().map((color) => color.toHex()).join()
        // True Color cannot describe a hand-picked color.
        if (now.trueColor && !options.locked('star') && colors !== palette().defaults().map((color) => color.toHex()).join()) return set({ trueColor: false }, true, 'keep')
        const star = starOf(options.seed(), now)
        const read = readoutOf(star, presetOf(now))
        line.textContent = read.line
        about.textContent = read.about
        trueColor.checked = now.trueColor
        for (const show of shows) show(star, now)
        if (!drawings || worn === colors) return
        worn = colors
        wearStar({ colors: colors.split(',').map((hex) => parseHex(hex)!), knobs: drawings })
    }
    const sync = (shown: boolean): void => {
        if (isShown !== shown) {
            for (const element of only) element.hidden = (element.dataset['for'] === 'star') !== shown
            document.body.toggleAttribute('data-star', shown)
            $('sec-terrain').querySelector('h2')!.textContent = shown ? 'Surface' : 'Terrain & Atmosphere'
            $('sec-terrain').querySelector('[data-part="lock"]')!.ariaLabel = shown ? 'Lock Surface' : 'Lock Terrain and Atmosphere'
            for (const id of ['scale', 'detail']) $(id).closest('.ui-field')!.querySelector<HTMLElement>('.ui-tip')!.dataset['tip'] = shown ? `star-${id}` : id
        }
        isShown = shown
        if (!shown) {
            if (worn) wearStar(null)
            worn = ''
            return
        }
        if (!drawings) void import('../ui/starKnobs').then((loaded) => { drawings = loaded; refresh() }, (error: unknown) => { console.error('The star\'s slider knobs did not load.', error) })
        refresh()
        for (const [, lock] of locks) lock.apply()
    }
    return {
        sync, refresh,
        locked: (card) => locks.some(([name, lock]) => name === card && lock.locked()),
        unlock: () => { for (const [, lock] of locks) lock.set(false) },
    }
}
