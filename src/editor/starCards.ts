import type { PaletteController } from '../paletteSystem'
import type { RealId } from '../tsl/group/system'
import type { StarTypeId } from '../tsl/settings'
import { BUDDIES, BUDDY_IDS, type BuddyId, type BuddyKnobs, type BuddyPlace } from '../tsl/star/buddy'
import { namedPreset } from '../tsl/star/choice'
import { snap, type StarCard, type StarLocks } from '../tsl/star/follow'
import { parseHex } from '../ui/color'
import { setDescribed } from '../ui/dom'
import { setAvailable } from '../ui/hint'
import { setupSelects } from '../ui/select'
import { refreshSlider, setupSliders, takeOffStar, wearStar, type StarWear } from '../ui/slider'
import { $, fieldMarkup, moveSlider, percent, showReadout, signed } from './controls'
import { createSectionLock } from './sectionLock'

type Range = readonly [number, number, number]
type Read = (value: number) => string
const minus = (text: string): string => text.replace('-', '−')
const seconds: Read = (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} s`
export const READ = {
    contrast: percent, limb: percent, hatch: percent, strength: percent,
    warmth: (v) => minus(signed(Math.round(v * 100))),
    rotation: (v) => (Math.abs(v) < 0.05 ? 'Still' : `${v < 0 ? '↻' : '↺'} ${seconds(60 / Math.abs(v))} a turn`),
    churn: (v) => (v ? `${v.toFixed(1)} a minute` : 'Still'),
} satisfies Record<string, Read>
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
const SHARED = ['scale', 'detail', 'tilt', 'tip', 'pivot'] as const
export type SharedId = typeof SHARED[number]

export interface StarCardsOptions<Choice> {
    readonly choice: () => Choice
    readonly seed: () => number
    readonly locked: StarLocks
    readonly palette: () => PaletteController
    readonly cover: () => number
    // Null on a lone star, whose Rotation reads as time
    readonly rotation: () => string | null
    readonly system: () => RealId | null
    readonly set: (part: Partial<Choice>, settled: boolean, colors?: Repaint) => void
    readonly applyPreset: (id: string | null) => void
    readonly applySystem: (id: RealId, seed: number) => void
    readonly erupt: () => void
    /* `away` means it runs off the stage */
    readonly buddy: () => { readonly able: boolean, readonly knobs: BuddyKnobs, readonly place: BuddyPlace | null, readonly away: boolean }
    readonly setBuddy: (part: Partial<BuddyKnobs>) => void
    readonly onLock: () => void
}
export interface StarCards {
    readonly refresh: () => void
    readonly applyLocks: () => void
    /* false for the cards that every type shares */
    readonly locked: (card: StarCard) => boolean
    readonly setLocks: (locked: StarLocks) => void
    readonly drawings: () => Promise<StarWear['knobs']>
}

interface AnyPreset<Kind> {
    readonly id: string
    readonly label: string
    readonly group: string
    readonly settings: { readonly kind: Kind | 'seeded' }
}
interface BaseChoice<Kind> {
    readonly preset: string | null
    readonly kind: Kind | 'seeded'
    readonly kelvin: number | null
    readonly color: 'seeded' | 'vivid' | 'impossible'
    readonly trueColor: boolean
    readonly held: object
}
export interface Family<Star, Choice extends BaseChoice<Kind>, Kind extends string, Preset extends AnyPreset<Kind>> {
    readonly prefix: string
    readonly presets: readonly Preset[]
    readonly systems?: readonly (readonly [id: RealId, name: { readonly label: string, readonly seed: number, readonly fact: string }])[]
    readonly kinds: Readonly<Record<Kind, { readonly label: string }>>
    readonly starOf: (seed: number, choice: Choice) => Star
    readonly kelvinRange: (seed: number, choice: Choice) => Range
    readonly readout: (star: Star, preset: Preset | null) => { readonly line: string, readonly about: string }
}

/* Apart from the solo presets, which share names with four of the systems */
const systemPreset = (id: RealId): string => `system-${id}`

const resetButton = (label: string, reset: () => void, control: HTMLElement): HTMLButtonElement => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'ui-btn ui-btn--sm ui-btn--icon invisible'
    button.ariaLabel = `Reset ${label}`
    button.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#icon-reset"></use></svg>'
    // A reset hides the button, which drops its focus
    button.addEventListener('click', () => { reset(); control.focus() })
    return button
}
// Invisible, not hidden, so a row keeps its height under a drag
const offer = (button: HTMLElement, moved: boolean): void => { button.classList.toggle('invisible', !moved) }

export const createStarCards = <Star extends { readonly kelvin: number, readonly knobs: object }, Choice extends BaseChoice<Kind>, Kind extends string, Preset extends AnyPreset<Kind>>(
    options: StarCardsOptions<Choice>, { prefix, presets, systems = [], kinds, starOf, kelvinRange, readout }: Family<Star, Choice, Kind, Preset>,
) => {
    const { choice } = options
    const shows: ((star: Star, choice: Choice) => void)[] = []
    const set = (part: object, settled: boolean, colors?: Repaint): void => { options.set(part as Partial<Choice>, settled, colors) }

    const field = (into: string, id: string, label: string, control: string, tip?: string): HTMLElement => {
        $(into).insertAdjacentHTML('beforeend', fieldMarkup(id, label, control, tip))
        return $(into).lastElementChild as HTMLElement
    }
    interface SliderSpec {
        readonly range: Range
        // A STAR_KNOBS key
        readonly wears: string
        readonly read: (star: Star, choice: Choice) => { readonly value: number, readonly text: string, readonly held?: boolean, readonly idle?: string | null }
        readonly input: (value: number) => void
        readonly reset?: () => void
        readonly card?: StarCard
        readonly tip?: string | undefined
    }
    const slider = (into: string, name: string, label: string, { range: [low, high, step], wears, read, input: edit, reset, card, tip }: SliderSpec): HTMLElement => {
        const id = `${prefix}-${name}`
        const steps = (high - low) / step
        const root = field(into, id, label, `<div class="ui-slider" data-star="${wears}"${low < 0 ? ' data-center' : ''}${steps <= 12 ? ' data-notches' : ''}>
            <input id="${id}" type="range" min="${low}" max="${high}" step="${step}" autocomplete="off"></div>`, tip)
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
        return root
    }
    type Item = readonly [value: string, text: string, group?: string]
    const select = (into: string, name: string, label: string, items: readonly Item[], change: (value: string) => void,
        read: (star: Star, choice: Choice) => { readonly value: string, readonly held?: boolean, readonly first?: string }, reset?: () => void, tip?: string): HTMLElement => {
        const id = `${prefix}-${name}`
        const root = field(into, id, label, `<select id="${id}" class="ui-select" autocomplete="off"></select>`, tip)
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
        return root
    }
    const knob = (into: string, id: string, { label, range }: { readonly label: string, readonly range: Range }, read: Read, tip?: string): HTMLElement => {
        const valueOf = (from: object): number | undefined => (from as Readonly<Record<string, number>>)[id]
        return slider(into, id, label, {
            range, wears: id, tip,
            read: ({ knobs }, { held }) => ({ value: valueOf(knobs)!, text: (id === 'rotation' && options.rotation()) || read(valueOf(knobs)!), held: valueOf(held) !== undefined }),
            input: (value) => { set({ held: { ...choice().held, [id]: value } }, false) },
            reset: () => { set({ held: Object.fromEntries(Object.entries(choice().held).filter(([each]) => each !== id)) }, true) },
        })
    }

    const layerOf = ({ preset }: Choice) => presets.find(({ id }) => id === preset)
    const presetOf = (now: Choice): Preset | null => namedPreset(presets, now)

    const top = `${prefix}-class`
    const items: Item[] = presets.map(({ id, label, group }) => [id, label, group])
    items.splice(presets.filter(({ group }) => group === 'Real Stars').length, 0, ...systems.map(([id, { label }]): Item => [systemPreset(id), label, 'Real Systems']))
    select(top, 'preset', 'Preset', [['', 'None'], ...items],
        (value) => {
            const system = systems.find(([id]) => systemPreset(id) === value)
            if (system) options.applySystem(system[0], system[1].seed)
            else options.applyPreset(value || null)
        }, (_, now) => {
            const system = options.system()
            return { value: system ? systemPreset(system) : presetOf(now)?.id ?? '' }
        }, undefined, 'star-preset')
    select(top, 'kind', 'Kind', [['seeded', 'Seeded'], ...(Object.keys(kinds) as Kind[]).map((id) => [id, kinds[id].label] as const)],
        (kind) => { set({ kind, preset: null }, true) },
        (_, now) => ({ value: now.kind === 'seeded' ? layerOf(now)?.settings.kind ?? 'seeded' : now.kind }), undefined, 'star-kind')
    const heat = (): Range => kelvinRange(options.seed(), choice())
    slider(top, 'kelvin', 'Temperature', {
        range: [0, HEAT_STEPS, 1], wears: 'temperature', tip: 'star-kelvin',
        read: ({ kelvin }, now) => {
            const [low, high] = heat()
            return { value: Math.round(Math.log(kelvin / low) / Math.log(high / low) * HEAT_STEPS), text: `${kelvin.toLocaleString('en-US')} K`, held: now.kelvin !== null }
        },
        input: (at) => { set({ kelvin: kelvinAt(heat(), at) }, false) }, reset: () => { set({ kelvin: null }, true) },
    })
    const trueColor = $<HTMLInputElement>(`${prefix}-true-color`)
    const colorAndBuddy = (): void => {
        select(top, 'color', 'Color', [['seeded', 'Seeded'], ['vivid', 'By Temperature'], ['impossible', 'Impossible']],
            (color) => { set({ color, trueColor: false }, true, 'reset') }, (_, now) => ({ value: now.color, first: layerOf(now) ? 'Preset' : 'Seeded' }), undefined, 'star-color')
        const fields = `${prefix}-buddy-fields`
        trueColor.closest('.ui-option')!.insertAdjacentHTML('afterend', `<div class="ui-option"><label class="ui-label" for="${prefix}-buddy">Scale Buddy</label>
            <button type="button" class="ui-tip" data-tip="star-buddy" aria-label="About Scale Buddy">?</button>
            <input id="${prefix}-buddy" class="ui-switch" type="checkbox" role="switch" autocomplete="off"></div><div id="${fields}" hidden></div>`)
        select(fields, 'buddy-pick', 'Buddy', [['', 'Best Fit'], ...BUDDY_IDS.map((id) => [id, BUDDIES[id].label] as const)],
            (pick) => { options.setBuddy({ pick: (pick || null) as BuddyId | null }) }, () => {
                const { knobs: { pick }, place } = options.buddy()
                return { value: pick ?? '', first: place && !pick ? `Best Fit: ${place.label.text}` : 'Best Fit' }
            }, undefined, 'star-buddy-pick')
        const on = $<HTMLInputElement>(`${prefix}-buddy`)
        on.addEventListener('change', () => { options.setBuddy({ on: on.checked }) })
        const hint = $(`${prefix}-buddy-pick-hint`)
        hint.classList.add('ui-hint--plain')
        shows.push(() => {
            const { able, knobs, place, away } = options.buddy()
            on.disabled = !able
            on.checked = able && knobs.on
            $(fields).hidden = !on.checked
            const text = !place ? '' : [
                place.fit === 'edge' ? 'Too big for the picture, so only its near edge shows.' : place.across < 1 ? 'Smaller than one pixel here, so a dot marks the spot.' : '',
                away ? 'It runs past the edge of the stage. Press Fit to see it all.' : '',
            ].filter(Boolean).join(' ')
            if (hint.textContent !== text) hint.textContent = text
            hint.hidden = !text
            setDescribed($(`${prefix}-buddy-pick`), hint.id, !!text)
        })
    }
    trueColor.addEventListener('change', () => { set({ trueColor: trueColor.checked, color: trueColor.checked ? 'vivid' : 'seeded' }, true, 'reset') })
    $(`${prefix}-erupt`).addEventListener('click', options.erupt)

    const finish = (sections: readonly (readonly [StarCard, string])[], drawings: StarCards['drawings']): StarCards => {
        const locks = sections.map(([card, id]) => [card, createSectionLock($(id), options.onLock)] as const)
        const [line, about] = [$(`${prefix}-line`), $(`${prefix}-about`)]
        const refresh = (): void => {
            const now = choice()
            const palette = options.palette()
            // True Color can't describe a hand-picked color
            if (now.trueColor && !options.locked('star') && hexOf(palette.colors()) !== hexOf(palette.defaults())) return set({ trueColor: false }, true, 'keep')
            const star = starOf(options.seed(), now)
            const read = readout(star, presetOf(now))
            line.textContent = read.line
            about.textContent = systems.find(([id]) => id === options.system())?.[1].fact ?? read.about
            trueColor.checked = now.trueColor
            for (const show of shows) show(star, now)
        }
        return {
            refresh, drawings,
            applyLocks: () => { for (const [, lock] of locks) lock.apply() },
            locked: (card) => locks.some(([name, lock]) => name === card && lock.locked()),
            setLocks: (wanted) => { for (const [card, lock] of locks) lock.set(wanted(card)) },
        }
    }
    return { slider, select, knob, set, layerOf, colorAndBuddy, onShow: (show: (star: Star, choice: Choice) => void) => { shows.push(show) }, finish }
}

const hexOf = (colors: readonly { toHex: () => string }[]): string => colors.map((color) => color.toHex()).join()

export const nameField = (id: 'scale' | 'detail' | 'cover', label: string, tip?: string, wears: string = id): void => {
    const root = $(id).closest('.ui-field')!
    root.querySelector('label')!.textContent = label
    const about = root.querySelector<HTMLElement>('.ui-tip')!
    about.ariaLabel = `About ${label}`
    if (tip) about.dataset['tip'] = tip
    root.querySelector<HTMLElement>('.ui-slider')!.dataset['star'] = wears
    refreshSlider($<HTMLInputElement>(id))
    root.querySelector('.ui-row-end button')!.ariaLabel = id === 'cover' ? `Go back to the seed's ${label.toLowerCase()}` : `Reset ${label}`
}

export interface StarShellOptions {
    readonly palette: () => PaletteController
    readonly moved: (id: SharedId) => boolean
    readonly release: (id: SharedId) => void
}
/* `data-for` is a star type, 'stars' for them all, or 'planets' for the rest */
export const setupStarShell = ({ palette, moved, release }: StarShellOptions) => {
    const resets = SHARED.map((id) => {
        const output = $(`${id}-value`)
        const end = document.createElement('span')
        end.className = 'ui-row-end'
        const button = resetButton(id[0]!.toUpperCase() + id.slice(1), () => { release(id) }, $(id))
        button.dataset['for'] = 'stars'
        button.hidden = true
        output.before(end)
        end.append(button, output)
        return [id, button] as const
    })
    const only = document.querySelectorAll<HTMLElement>('[data-for]')
    const drawings: Partial<Record<StarTypeId, StarWear['knobs']>> = {}
    let up: { readonly type: StarTypeId, readonly cards: StarCards } | null = null
    let worn = ''

    const refresh = (): void => {
        if (!up) return
        const { type, cards } = up
        cards.refresh()
        for (const [id, button] of resets) offer(button, moved(id))
        const knobs = drawings[type]
        const colors = hexOf(palette().colors())
        if (!knobs || worn === `${type} ${colors}`) return
        worn = `${type} ${colors}`
        wearStar({ colors: colors.split(',').map((hex) => parseHex(hex)!), knobs })
    }
    const sync = (next: typeof up): void => {
        const type = next?.type
        if (up?.type !== type) {
            for (const element of only) {
                const wanted = element.dataset['for']
                element.hidden = wanted === 'planets' ? type !== undefined : wanted === 'stars' ? type === undefined : wanted !== type
            }
            document.body.toggleAttribute('data-star', type !== undefined)
            $('sec-terrain').querySelector('h2')!.textContent = type ? 'Surface' : 'Terrain & Atmosphere'
            $('sec-terrain').querySelector('[data-part="lock"]')!.ariaLabel = type ? 'Lock Surface' : 'Lock Terrain and Atmosphere'
            for (const [id, label] of [['scale', 'Scale'], ['detail', 'Detail']] as const) nameField(id, label, type ? `star-${id}` : id)
            // main.ts sets Cover's tip for each type
            nameField('cover', 'Cover')
            if (up) takeOffStar(drawings[up.type])
            worn = ''
        }
        up = next
        if (!up) return
        const { cards } = up
        if (type && !drawings[type]) void cards.drawings().then((loaded) => { drawings[type] = loaded; refresh() }, (error: unknown) => { console.error('The star\'s slider knobs did not load.', error) })
        refresh()
        cards.applyLocks()
    }
    return { sync, refresh }
}
