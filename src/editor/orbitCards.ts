import { KINDS as DEAD_KINDS, KIND_IDS as DEAD_KIND_IDS } from '../tsl/deadStar/spec'
import { centerOf, shapeOf } from '../tsl/group/opening'
import { closestOf, distanceOf, spillOf, widthsOf } from '../tsl/group/orbits'
import { SHAPES } from '../tsl/group/stories'
import { SYSTEM_LIMITS, type Body, type NovaId, type RealId, type ShapeId, type StreamId, type System } from '../tsl/group/system'
import { tipLimits, type StarTypeId } from '../tsl/settings'
import { modelOf } from '../tsl/star/family'
import { snap } from '../tsl/star/follow'
import { KINDS, KIND_IDS } from '../tsl/star/spec'
import { setDescribed, setText } from '../ui/dom'
import { setAvailable } from '../ui/hint'
import { setupCard } from '../ui/sections'
import * as orbitKnobs from '../ui/orbitKnobs'
import { setupSelects } from '../ui/select'
import { setupSliders, wearRing } from '../ui/slider'
import { $, fieldMarkup, moveSlider, percent, showReadout } from './controls'
import { LETTERS, nameOf } from './groupCards'
import { createSectionLock } from './sectionLock'

const STREAM_LOOKS: Readonly<Record<StreamId, string>> = { silk: 'Silk', clots: 'Clots', braid: 'Braid' }
const NOVA_LOOKS: Readonly<Record<NovaId, string>> = { blast: 'Blast', bloom: 'Bloom', plain: 'Plain', petals: 'Petals', knots: 'Knots' }
// Widths; the third star circles farther out
const FARTHEST = 4

type Range = readonly [number, number, number]
type Kind = 'seeded' | keyof typeof KINDS | keyof typeof DEAD_KINDS
interface Shown { readonly value: number, readonly text: string, readonly held?: boolean, readonly idle?: string | null, readonly range?: readonly [number, number] }
interface OrbitPose { readonly tilt: number, readonly tip: number, readonly pivot: number }

interface OrbitCardsOptions {
    readonly group: () => System | null
    readonly system: () => RealId | null
    /* A light, a middle, and a dark one, packed */
    readonly colors: (id: string) => readonly number[]
    /* In the sliders' degrees */
    readonly pose: () => OrbitPose
    readonly setPose: (change: Partial<OrbitPose>, settled: boolean) => void
    /* Whether the World tab's lock holds this star */
    readonly held: (id: string) => boolean
    /* The star that a nova can start on */
    readonly burster: () => string | null
    /* Numbers and looks; `settled` is false mid-drag */
    readonly edit: (next: (system: System) => System, settled: boolean) => void
    readonly orbit: (outer: boolean, change: { readonly distance?: number, readonly eccentricity?: number }, settled: boolean) => void
    readonly resize: (id: string, size: number | null, settled: boolean) => void
    readonly settle: () => void
    readonly shape: (shape: Exclude<ShapeId, 'pair'>) => void
    readonly kind: (id: string, type: StarTypeId, kind: Kind) => void
    readonly reroll: (id: string) => void
    readonly remove: (id: string) => void
    readonly burst: (id: string) => void
}

const icon = (name: string): string => `<svg class="ui-icon" aria-hidden="true"><use href="#icon-${name}"></use></svg>`
const cardMarkup = (id: string, label: string, buttons: string): string => `<div id="${id}" class="ui-card ui-frame" role="group" aria-label="${label}">
    <div class="ui-card-head"><h3><button type="button" class="ui-card-toggle" data-part="toggle" aria-expanded="true" aria-controls="${id}-body"><span>${label}</span></button></h3>${buttons}</div>
    <div id="${id}-body" class="ui-body" data-part="body"></div></div>`
const lockMarkup = (label: string): string => `<button type="button" class="ui-btn ui-btn--sm ui-btn--icon ui-btn--lock" data-part="lock" data-tip="lockCard" aria-label="Lock ${label}" aria-pressed="false">
    <svg class="ui-icon when-on" aria-hidden="true"><use href="#icon-locked"></use></svg><svg class="ui-icon when-off" aria-hidden="true"><use href="#icon-unlocked"></use></svg></button>`
const buttonMarkup = (id: string, name: string, tip: string, danger = false): string =>
    `<button id="${id}" type="button" class="ui-btn ui-btn--sm ui-btn--icon${danger ? ' ui-btn--danger' : ''}" data-tip="${tip}">${icon(name)}</button>`
const LOCKED = 'Locked: rerolls and edits paused'

/* Kept apart from the ring cards, since these load with a group */
export const setupOrbitCards = (list: HTMLElement, options: OrbitCardsOptions) => {
    const { group } = options
    const addCard = (id: string, label: string, buttons: string): HTMLElement => {
        list.insertAdjacentHTML('beforeend', cardMarkup(id, label, buttons))
        const card = $(id)
        setupCard(card)
        return card
    }
    const addField = (card: HTMLElement, id: string, label: string, control: string, tip: string): HTMLElement => {
        const body = $(`${card.id}-body`)
        body.insertAdjacentHTML('beforeend', fieldMarkup(id, label, control, tip))
        return body.lastElementChild as HTMLElement
    }
    const addSlider = (card: HTMLElement, name: string, label: string, [low, high, step]: Range, art: string, tip: string, input: (value: number) => void, reset?: () => void, settle = options.settle) => {
        const id = `${card.id}-${name}`
        const root = addField(card, id, label, `<div class="ui-slider" ${art}${low < 0 ? ' data-center' : ''}><input id="${id}" type="range" min="${low}" max="${high}" step="${step}" autocomplete="off"></div>`, tip)
        const slider = $<HTMLInputElement>(id)
        const end = root.querySelector('.ui-row-end')!
        end.innerHTML = `${reset ? `<button type="button" class="ui-btn ui-btn--sm ui-btn--icon invisible" aria-label="Reset ${label}">${icon('reset')}</button>` : ''}<output id="${id}-value" class="ui-readout" for="${id}"></output>`
        const button = end.querySelector('button')
        button?.addEventListener('click', () => { reset!(); slider.focus() })
        setupSliders(root)
        slider.addEventListener('input', () => { input(snap(slider.valueAsNumber, [Number(slider.min), Number(slider.max), step])) })
        for (const type of ['change', 'pointerup']) slider.addEventListener(type, settle)
        return {
            root,
            show: ({ value, text, held = false, idle, range }: Shown, locked: boolean): void => {
                if (range) [slider.min, slider.max] = range.map(String) as [string, string]
                moveSlider(slider, value)
                showReadout(slider, text)
                button?.classList.toggle('invisible', !held)
                if (idle === undefined || locked) return
                const hint = $(`${id}-hint`)
                hint.textContent = idle
                setAvailable(slider, hint, idle === null)
            },
        }
    }
    const addSelect = (card: HTMLElement, name: string, label: string, items: string, tip: string, change: (value: string) => void) => {
        const id = `${card.id}-${name}`
        const root = addField(card, id, label, `<select id="${id}" class="ui-select" autocomplete="off">${items}</select>`, tip)
        setupSelects(root)
        const menu = $<HTMLSelectElement>(id)
        menu.addEventListener('change', () => { change(menu.value) })
        return { root, menu }
    }
    const choices = (labels: Readonly<Record<string, string>>): string => Object.entries(labels).map(([value, text]) => `<option value="${value}">${text}</option>`).join('')
    const lockHint = (card: HTMLElement): void => {
        $(`${card.id}-body`).insertAdjacentHTML('afterbegin', `<p id="${card.id}-locked" class="ui-hint" data-part="locked" hidden>${LOCKED}</p>`)
    }

    const arrangement = addCard('orbit-arrangement', 'Arrangement', lockMarkup('Arrangement'))
    lockHint(arrangement)
    const shape = addSelect(arrangement, 'shape', 'Arrangement', choices({ triple: SHAPES.triple, eight: SHAPES.eight }), 'orbitArrangement', (value) => { options.shape(value as 'triple' | 'eight') })
    // Between two steps of the slider, the stars touch
    const touching = (value: number, least: number): number => value < least + 0.006 ? 0 : value
    const orbitSlider = (name: string, label: string, outer: boolean, most: number, tip: string) => addSlider(arrangement, name, label, [1, most, 0.01], `data-ring="${name}"`, tip, (value) => {
        const system = group()
        if (system) options.orbit(outer, { distance: touching(value, closestOf(system, centerOf(system, outer))) }, false)
    })
    const distance = orbitSlider('distance', 'Distance', false, FARTHEST, 'orbitDistance')
    const third = orbitSlider('third', 'Third Star\'s Distance', true, SYSTEM_LIMITS.distance[1], 'orbitThird')
    // Pixels measures the widest star, so three of one size grow by coming closer
    const eightSize = addSlider(arrangement, 'size', 'Size', [0.3, 1, 0.01], 'data-ring="eight"', 'orbitEightSize', (value) => {
        const system = group()
        if (system) options.orbit(true, { distance: value >= 1 ? 0 : closestOf(system, centerOf(system, true)) / value }, false)
    })
    const eccentricity = addSlider(arrangement, 'eccentricity', 'Orbit Shape', SYSTEM_LIMITS.eccentricity, 'data-ring="stretch"', 'orbitShape', (value) => { options.orbit(false, { eccentricity: value }, false) })
    const stream = addSlider(arrangement, 'stream', 'Stream', SYSTEM_LIMITS.stream, 'data-ring="stream"', 'orbitStream',
        (value) => { options.edit((system) => ({ ...system, stream: value }), false) }, () => { options.edit((system) => ({ ...system, stream: null }), true) })
    const without = (system: System, key: 'streamLook' | 'novaLook'): System => { const { [key]: _, ...rest } = system; return rest }
    const streamLook = addSelect(arrangement, 'stream-look', 'Stream Look', choices(STREAM_LOOKS), 'orbitStreamLook',
        (value) => { options.edit((system) => value === 'silk' ? without(system, 'streamLook') : { ...system, streamLook: value as StreamId }, true) })
    const novaLook = addSelect(arrangement, 'nova-look', 'Nova Look', choices(NOVA_LOOKS), 'orbitNovaLook',
        (value) => { options.edit((system) => value === 'blast' ? without(system, 'novaLook') : { ...system, novaLook: value as NovaId }, true) })
    $('orbit-arrangement-body').insertAdjacentHTML('beforeend', `<div class="ui-field"><button id="orbit-nova" type="button" class="ui-btn">Set Off a Nova</button><p id="orbit-nova-hint" class="ui-hint ui-hint--plain"></p></div>`)
    const nova = $<HTMLButtonElement>('orbit-nova')
    setDescribed(nova, 'orbit-nova-hint', true)
    nova.addEventListener('click', () => { const id = options.burster(); if (id) options.burst(id) })

    const pose = addCard('orbit-pose', 'Orbit Pose', lockMarkup('Orbit Pose'))
    lockHint(pose)
    const [tipLow, tipHigh] = tipLimits('star')
    const turns = ([['tilt', 'Tilt', [0, 360, 1]], ['tip', 'Tip', [tipLow, tipHigh, 1]], ['pivot', 'Pivot', [0, 360, 1]]] as const).map(([key, label, range]) =>
        [key, addSlider(pose, key, label, range, `data-planet="${key}"`, `orbit-${key}`, (value) => { options.setPose({ [key]: value }, false) }, undefined, () => { options.setPose({}, true) })] as const)
    const tipHint = $('orbit-pose-tip-hint')
    tipHint.textContent = '0 is edge-on, 90 is face-on'
    tipHint.classList.add('ui-hint--plain')
    tipHint.hidden = false
    setDescribed($('orbit-pose-tip'), tipHint.id, true)

    const locks = { arrangement: createSectionLock(arrangement, () => { sync() }), pose: createSectionLock(pose, () => { sync() }) }

    const KIND_ITEMS = `<option value="seeded">Seeded</option><optgroup label="Star">${KIND_IDS.map((id) => `<option value="star:${id}">${KINDS[id].label}</option>`).join('')}</optgroup>
        <optgroup label="Dead Star">${DEAD_KIND_IDS.map((id) => `<option value="deadStar:${id}">${DEAD_KINDS[id].label}</option>`).join('')}</optgroup>`
    const kindShown = ({ type, choice }: Body): string => {
        const settings = modelOf(type).presets.find(({ id }) => id === choice.preset)?.settings as { readonly kind?: string } | undefined
        const kind = choice.kind === 'seeded' ? settings?.kind ?? 'seeded' : choice.kind
        return kind === 'seeded' ? kind : `${type}:${kind}`
    }
    const dress = (root: HTMLElement, bodies: readonly Body[]): void => {
        wearRing(root.querySelectorAll<HTMLElement>('.ui-slider[data-ring]'), { colors: bodies.flatMap(({ id }) => options.colors(id)), knobs: orbitKnobs })
    }
    const createStar = (index: number) => {
        const card = addCard(`orbit-star-${LETTERS[index]!.toLowerCase()}`, `Star ${LETTERS[index]!}`, buttonMarkup(`orbit-star-${index}-reroll`, 'dice', 'companionReroll') + buttonMarkup(`orbit-star-${index}-remove`, 'close', 'companionRemove', true))
        lockHint(card)
        const hint = $(`${card.id}-locked`)
        hint.textContent = 'This star is locked on the World tab'
        const idNow = (): string => group()!.bodies[index]!.id
        const kind = addSelect(card, 'kind', 'Kind', KIND_ITEMS, 'companionKind', (value) => {
            const [type, id] = value.includes(':') ? value.split(':') as [StarTypeId, Kind] : [group()!.bodies[index]!.type, 'seeded' as const]
            options.kind(idNow(), type, id)
        })
        const size = addSlider(card, 'size', 'Size', SYSTEM_LIMITS.size, 'data-ring="size"', 'companionSize', (value) => { options.resize(idNow(), value, false) }, () => { options.resize(idNow(), null, true) })
        const [reroll, remove] = [$<HTMLButtonElement>(`orbit-star-${index}-reroll`), $<HTMLButtonElement>(`orbit-star-${index}-remove`)]
        reroll.addEventListener('click', () => { options.reroll(idNow()) })
        remove.addEventListener('click', () => { options.remove(idNow()) })
        return {
            card,
            sync: (system: System): void => {
                const body = system.bodies[index]
                card.hidden = !body
                if (!body) return
                const letter = `Star ${LETTERS[index]!}`
                const title = `${letter}: ${nameOf(body, index, options.system())}`
                setText(card.querySelector('[data-part="toggle"] span')!, title)
                card.ariaLabel = title
                reroll.ariaLabel = `Reroll ${letter}`
                remove.ariaLabel = `Remove ${letter}`
                const held = options.held(body.id)
                hint.hidden = !held
                for (const control of [kind.menu, reroll]) {
                    control.disabled = held
                    setDescribed(control, hint.id, held)
                }
                kind.menu.value = kindShown(body)
                const widths = widthsOf(system), width = widths[index]!
                const widest = Math.max(...widths.filter((_, i) => i !== index))
                dress(card, [system.bodies.find((_, i) => i !== index && widths[i] === widest)!, body])
                size.show({ value: width, text: percent(width), held: body.size !== null && shapeOf(system) !== 'eight', idle: shapeOf(system) === 'eight' ? 'All three share one size' : null }, false)
            },
        }
    }
    const stars = LETTERS.map((_, i) => createStar(i))

    const wide = (value: number): string => `${value.toFixed(2)} widths`
    const readouts = (system: System): void => {
        const [inner, outer, eight] = [centerOf(system, false), centerOf(system, true), shapeOf(system) === 'eight']
        const locked = locks.arrangement.locked()
        shape.root.hidden = system.bodies.length < 3
        if (eight || inner !== outer) shape.menu.value = eight ? 'eight' : 'triple'
        const showDistance = (slider: typeof distance, center: typeof inner, most: number): void => {
            const [now, least] = [distanceOf(system, center), closestOf(system, center)]
            slider.show({ value: now, text: wide(now), range: [Math.floor(least * 100) / 100, Math.max(most, Math.ceil(least * 100) / 100 + 0.5)] }, locked)
        }
        distance.root.hidden = eight
        showDistance(distance, inner, FARTHEST)
        third.root.hidden = inner === outer
        if (inner !== outer) showDistance(third, outer, SYSTEM_LIMITS.distance[1])
        eightSize.root.hidden = !eight
        if (eight) { const size = Math.min(1, closestOf(system, outer) / distanceOf(system, outer)); eightSize.show({ value: size, text: percent(size) }, locked) }
        eccentricity.show({ value: inner.eccentricity, text: inner.eccentricity ? inner.eccentricity.toFixed(2) : 'Round', idle: eight ? 'The figure-eight has one shape' : null }, locked)
        const spill = spillOf(system)
        dress(arrangement, system.bodies)
        // Its drawing has the giver first
        if (spill) dress(stream.root, [system.bodies[spill.donor]!, system.bodies[spill.receiver]!])
        stream.show({ value: system.stream ?? spill?.flow ?? 0, text: spill ? percent(spill.flow) : 'Off', held: system.stream !== null && !eight, idle: eight ? 'These three never settle into giver and taker' : null }, locked)
        streamLook.menu.value = system.streamLook ?? 'silk'
        novaLook.menu.value = system.novaLook ?? 'blast'
        const can = options.burster() !== null
        if (!locked) nova.disabled = !can
        setText($('orbit-nova-hint'), can ? 'The white dwarf steals gas until it bursts.' : 'Only a white dwarf that takes gas can burst. Try Mira.')
        const now = options.pose()
        for (const [key, slider] of turns) slider.show({ value: now[key], text: `${Math.round(now[key])}°` }, locks.pose.locked())
        for (const star of stars) star.sync(system)
    }
    const sync = (): void => {
        const system = group()
        list.hidden = !system
        if (!system) return
        readouts(system)
        for (const lock of Object.values(locks)) lock.apply()
    }
    return {
        sync, locks,
        /* Its Remove button is gone after a click */
        focusLast: (): void => { stars.filter(({ card }) => !card.hidden).at(-1)?.card.querySelector<HTMLButtonElement>('.ui-card-toggle')?.focus() },
    }
}
