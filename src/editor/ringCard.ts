import {
    CURVES, CURVED_KEYS, HOST_RADIUS, MATCH_PLANET_SPEED, RING_UNITS, outerEdge, ringFrameCells, ringsFit, braidStrands, isRocky, matchesPlanet, PALETTES, STYLES, type CurvedKey, type PaletteId, type RingSpec, type StyleId, type Swatches,
} from '../tsl/ring/spec'
import { MAX_RINGS, RING_LIMITS } from '../tsl/settings'
import { setupSelects } from '../ui/select'
import { setupSliders } from '../ui/slider'
import type { ColorPicker } from '../ui/colorPicker'
import { setupCard } from '../ui/sections'
import { paintSwatch } from '../ui/swatch'
import { $, moveSlider, showReadout, type OnEdit } from './controls'
import { createSectionLock } from './sectionLock'

interface RingCardOptions {
    readonly card: HTMLElement
    readonly number: () => number
    readonly remove: () => void
    readonly cap: (key: CurvedKey | 'shape', current: RingSpec) => number
    readonly accepts: (ring: RingSpec) => boolean
    readonly picker: ColorPicker
    readonly ring: () => RingSpec | undefined
    /* settled: false mid-drag */
    readonly setRing: (ring: RingSpec, settled: boolean) => void
    readonly hosts: () => boolean
    // Degrees. A locked ring's pitch slider moves the tip.
    readonly tip: () => number
    readonly setTip: (tip: number, settled: boolean) => void
    readonly planetSpeed: () => number
    readonly isSeeded: (ring: RingSpec) => boolean
    readonly seededColors: () => Swatches
    readonly onEdit: OnEdit
    readonly onLock: (locked: boolean) => void
}

interface RingCard {
    sync: () => void
    /* Editor-only: a locked ring keeps every value through a reroll, a type change, and a palette change. */
    locked: () => boolean
    unlock: () => void
    clearCustom: (adoptNext?: boolean) => void
}

const percent = (value: number): string => `${Math.round(value * 100)}%`
const widths = (value: number): string => `${value} planet${value === 1 ? '' : 's'}`
const SHOWN: Record<Exclude<CurvedKey, 'speed'>, (value: number) => string> = {
    distance: widths, width: widths, thickness: (v) => (v ? percent(v) : 'Flat'), density: percent, scale: widths, detail: percent,
}
const SCALE_TIPS: Partial<Record<StyleId, string>> = { braid: 'braidScale', ice: 'iceScale' }
const DETAIL_TIPS: Partial<Record<StyleId, string>> = { braid: 'braidDetail', ice: 'iceDetail' }

const createRingCard = ({ card, number, remove, cap, accepts, picker, ring, setRing, hosts, tip, setTip, planetSpeed, isSeeded, seededColors, onEdit, onLock }: RingCardOptions): RingCard => {
    const field = <T extends HTMLElement = HTMLElement>(id: string): T => $(card.id + '-' + id)
    const style = field<HTMLSelectElement>('ring-style')
    const palette = field<HTMLSelectElement>('ring-palette')
    const on = field<HTMLInputElement>('ring-on')
    const equator = field<HTMLInputElement>('ring-equator')
    const shadow = field<HTMLInputElement>('ring-shadow')
    const shape = field<HTMLInputElement>('ring-shape')
    const roll = field<HTMLInputElement>('ring-card-roll')
    const pitch = field<HTMLInputElement>('ring-card-pitch')
    const curved = CURVED_KEYS.map((key) => ({ key, input: field<HTMLInputElement>(`ring-${key}`) }))
    const swatches = Array.from({ length: 6 }, (_, i) => field<HTMLButtonElement>(`ring-color-${i}`))
    const customOption = new Option('Custom', 'custom')
    let customColors: Swatches | null = null
    // True at boot and after loading a link, so an unmatched ring palette becomes Custom once.
    let adoptCustom = true
    setupCard(card)
    setupSliders(card)
    setupSelects(card)
    const lock = createSectionLock(card, (locking) => {
        if (locking) picker.close()
        sync()
        onLock(locking)
    })

    const change = (edit: Partial<RingSpec>, settled = true): void => {
        const current = ring()
        if (!current) return
        const next = { ...current, ...edit }
        if (!accepts(next)) {
            sync()
            return
        }
        setRing(next, settled)
        if (settled) {
            sync()
            onEdit(true)
        } else {
            readouts()
            onEdit(false)
        }
    }

    const tipped = (current: RingSpec): number | null => current.equatorial ? tip() : null
    const pitchOf = (current: RingSpec): number => tipped(current) ?? current.pitch

    // At rising phase (planet speed <= 0), negative ring speed turns clockwise (↻), matching the planet.
    const showRotation = (input: HTMLInputElement, value: number): void => {
        if (matchesPlanet(value)) {
            $(`${input.id}-value`).textContent = 'Matches planet'
            input.setAttribute('aria-valuetext', 'Matches planet')
            return
        }
        const effective = planetSpeed() > 0 ? -value : value
        const amount = percent(Math.abs(value))
        $(`${input.id}-value`).textContent = value === 0 ? '0' : `${effective < 0 ? '↻' : '↺'} ${amount}`
        input.setAttribute('aria-valuetext', value === 0 ? '0, still' : `${amount}, ${effective < 0 ? 'clockwise' : 'counterclockwise'}`)
    }

    const showPalette = (colors: Swatches): void => {
        const named = (Object.keys(PALETTES) as PaletteId[]).find((id) => PALETTES[id].join() === colors.join())
        const match = seededColors().join() === colors.join() ? 'seeded' : named ?? (lock.locked() && isSeeded(ring()!) ? 'seeded' : null)
        if (match === null && adoptCustom) customColors = colors
        adoptCustom = false
        const showCustom = customColors !== null || match === null
        if (showCustom && !customOption.parentElement) palette.append(customOption)
        else if (!showCustom && customOption.parentElement) customOption.remove()
        palette.value = match ?? 'custom'
    }

    const readouts = (): void => {
        const current = ring()
        if (!current) return
        for (const { key, input } of curved) {
            if (key === 'speed') showRotation(input, current.speed)
            else if (key === 'detail' && current.style === 'braid') showReadout(input, String(braidStrands(current.detail)))
            else showReadout(input, SHOWN[key](current[key]))
        }
        showReadout(shape, current.shape === 0 ? 'Rounded' : current.shape === 1 ? 'Sharp' : percent(current.shape))
        showReadout(roll, `${current.equatorial ? 0 : current.roll}°`)
        showReadout(pitch, `${pitchOf(current)}°`)
    }

    const sync = (): void => {
        const current = ring()
        const host = hosts()
        card.hidden = !host || !current
        if (!current || !host) return
        const label = 'Ring ' + number()
        card.setAttribute('aria-label', label)
        card.querySelector('[data-part="toggle"] span')!.textContent = label
        on.setAttribute('aria-label', 'Show ' + label)
        card.querySelector('.ui-swatches')!.setAttribute('aria-label', label + ' colors')
        field('ring-remove').setAttribute('aria-label', 'Remove ' + label)
        card.querySelector('[data-part="lock"]')!.setAttribute('aria-label', 'Lock ' + label)
        const info = STYLES[current.style]
        style.value = current.style
        field('ring-style-about').textContent = info.about
        field('ring-scale-label').textContent = info.scaleIs
        field('ring-detail-label').textContent = info.detailIs
        const scaleTip = field('ring-scale-tip')
        const detailTip = field('ring-detail-tip')
        const customScale = SCALE_TIPS[current.style]
        const customDetail = DETAIL_TIPS[current.style]
        scaleTip.dataset['tip'] = customScale ?? 'ringScale'
        detailTip.dataset['tip'] = customDetail ?? 'ringDetail'
        scaleTip.setAttribute('aria-label', customScale ? `About ${info.scaleIs}` : 'About Scale')
        detailTip.setAttribute('aria-label', customDetail ? `About ${info.detailIs}` : 'About Detail')
        on.checked = current.on
        equator.checked = current.equatorial
        shadow.checked = current.shadow
        for (const { key, input } of curved) {
            input.max = String(cap(key, current))
            moveSlider(input, CURVES[key].place(current[key]))
        }
        shape.max = String(cap('shape', current))
        field('ring-shape-field').hidden = !isRocky(current.style)
        moveSlider(shape, Math.round(current.shape * 100))
        moveSlider(roll, current.equatorial ? 0 : current.roll)
        moveSlider(pitch, pitchOf(current))
        roll.disabled = current.equatorial
        pitch.disabled = current.equatorial
        showPalette(current.colors)
        swatches.forEach((swatch, i) => {
            swatch.value = current.colors[i]!
            paintSwatch(swatch, `Ring ${number()} color ${i + 1}`, current.colors[i]!)
        })
        readouts()
        lock.apply()
    }

    field('ring-remove').addEventListener('click', remove)
    on.addEventListener('change', () => { change({ on: on.checked }) })
    shadow.addEventListener('change', () => { change({ shadow: shadow.checked }) })
    // Unlocking leaves the ring where it is: a locked ring's roll is 0, and its pitch is the tip of a body that tips.
    equator.addEventListener('change', () => {
        const current = ring()
        change({
            equatorial: equator.checked, roll: 0,
            ...(equator.checked && { speed: MATCH_PLANET_SPEED }),
            ...(current && { pitch: pitchOf(current) }),
        })
    })
    style.addEventListener('change', () => { change({ style: style.value as StyleId }) })
    palette.addEventListener('change', () => {
        if (palette.value === 'custom') {
            if (customColors) change({ colors: customColors })
            else sync()
            return
        }
        change({ colors: palette.value === 'seeded' ? seededColors() : PALETTES[palette.value as PaletteId] })
    })
    for (const { key, input } of curved) {
        input.addEventListener('input', () => { change({ [key]: CURVES[key].read(input.valueAsNumber) }, false) })
        input.addEventListener('change', () => { change({}) })
    }
    shape.addEventListener('input', () => { change({ shape: shape.valueAsNumber / 100 }, false) })
    shape.addEventListener('change', () => { change({}) })
    roll.addEventListener('input', () => { change({ roll: roll.valueAsNumber % 360 }, false) })
    const pitchTo = (settled: boolean): void => {
        const current = ring()
        if (!current || tipped(current) === null) return change(settled ? {} : { pitch: pitch.valueAsNumber }, settled)
        setTip(pitch.valueAsNumber, settled)
        if (settled) sync()
        else readouts()
    }
    pitch.addEventListener('input', () => { pitchTo(false) })
    pitch.addEventListener('change', () => { pitchTo(true) })
    roll.addEventListener('change', () => { change({}) })
    swatches.forEach((swatch, i) => {
        swatch.addEventListener('click', () => {
            const reset = PALETTES.sand[i]!
            picker.open(swatch, {
                title: `Ring ${number()} color ${i + 1}`, color: swatch.value, reset, quickPicks: ring()?.colors ?? [],
                onChange: (color) => {
                    const current = ring()
                    if (!current) return
                    const colors = current.colors.map((old, at) => at === i ? color : old) as unknown as Swatches
                    customColors = colors
                    change({ colors }, false)
                    paintSwatch(swatch, `Ring ${number()} color ${i + 1}`, color)
                    showPalette(colors)
                },
                onCommit: () => { change({}) },
            })
        })
    })

    return {
        sync,
        locked: () => lock.locked(),
        unlock: () => { lock.set(false) },
        clearCustom: (adoptNext = false) => {
            customColors = null
            adoptCustom = adoptNext
        },
    }
}


type RingCardsOptions = Omit<RingCardOptions, 'card' | 'number' | 'remove' | 'cap' | 'accepts' | 'ring' | 'setRing'> & {
    rings: () => readonly RingSpec[]
    setRings: (rings: readonly RingSpec[], settled: boolean) => void
    newRing: (index: number) => RingSpec
    pixels: () => number
    limit: number
}

export const createRingCards = ({ rings, setRings, newRing, pixels, limit, ...options }: RingCardsOptions) => {
    const template = $<HTMLTemplateElement>('ring-card-template')
    const list = $('ring-cards')
    const add = $<HTMLButtonElement>('ring-add')
    const cards: { card: HTMLElement, controls: RingCard }[] = []
    let serial = 0
    const fits = (next: readonly RingSpec[]): boolean => ringsFit(next, pixels(), limit)
    const replace = (index: number, ring: RingSpec): RingSpec[] => rings().map((old, i) => i === index ? ring : old)
    const lastFit = (max: number, test: (value: number) => boolean): number => {
        let low = 0
        let high = max + 1
        while (low + 1 < high) {
            const middle = Math.floor((low + high) / 2)
            if (test(middle)) low = middle
            else high = middle
        }
        return low
    }
    const addition = (): RingSpec | null => {
        const worn = rings()
        if (!options.hosts() || worn.length >= MAX_RINGS) return null
        let next = newRing(worn.length)
        const last = worn.at(-1)
        if (last) {
            const host = { radius: HOST_RADIUS, pixels: pixels() }
            const distance = Math.ceil((outerEdge(last, host) - HOST_RADIUS + 0.1) * RING_UNITS) / RING_UNITS
            if (distance > RING_LIMITS.distance[1]) return null
            next = { ...next, distance, width: 0.4, equatorial: last.equatorial, roll: last.roll, pitch: last.pitch }
            if (!fits([...worn, next])) {
                const width = lastFit(CURVES.width.place(next.width), (position) =>
                    fits([...worn, { ...next, width: CURVES.width.read(position) }]))
                next = { ...next, width: CURVES.width.read(width) }
            }
        }
        return fits([...worn, next]) ? next : null
    }
    const removeAt = (index: number): void => {
        options.picker.close()
        cards.splice(index, 1)[0]?.card.remove()
    }
    const remove = (index: number): void => {
        removeAt(index)
        setRings(rings().filter((_, i) => i !== index), true)
        sync()
        options.onEdit(true)
        if (add.disabled) cards[Math.min(index, cards.length - 1)]?.card.querySelector<HTMLButtonElement>('.ui-card-toggle')?.focus()
        else add.focus()
    }

    const mount = (): void => {
        const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement
        card.id = 'orbit-ring-' + (++serial)
        for (const element of card.querySelectorAll<HTMLElement>('[id], [for], [aria-controls]')) {
            for (const attribute of ['id', 'for', 'aria-controls']) {
                const value = element.getAttribute(attribute)
                if (value) element.setAttribute(attribute, card.id + '-' + value)
            }
        }
        list.append(card)
        const index = (): number => cards.findIndex((entry) => entry.card === card)
        const controls = createRingCard({
            ...options, card, number: () => index() + 1, remove: () => remove(index()),
            ring: () => rings()[index()],
            accepts: (ring) => ringFrameCells(ring, pixels()) <= Math.max(limit, ringFrameCells(rings()[index()]!, pixels())),
            cap: (key, current) => {
                if (key !== 'distance' && key !== 'width' && key !== 'thickness' && key !== 'scale' && key !== 'shape') return 1000
                const position = key === 'shape' ? Math.round(current.shape * 100) : CURVES[key].place(current[key])
                const read = key === 'shape' ? (step: number) => step / 100 : CURVES[key].read
                if (key === 'shape' && !isRocky(current.style)) return 100
                return Math.max(position, lastFit(key === 'shape' ? 100 : 1000,
                    (step) => ringFrameCells({ ...current, [key]: read(step) }, pixels()) <= limit))
            },
            setRing: (ring, settled) => setRings(replace(index(), ring), settled),
        })
        cards.push({ card, controls })
    }

    const sync = (): void => {
        while (cards.length < rings().length) mount()
        while (cards.length > rings().length) cards.pop()!.card.remove()
        for (const { controls } of cards) controls.sync()
        add.disabled = addition() === null
        const tip = !options.hosts() ? 'addRingUnavailable' : rings().length >= MAX_RINGS ? 'addRingLimit'
            : add.disabled ? 'addRingFit' : 'addRing'
        add.dataset['tip'] = tip
        if (add.disabled) add.parentElement!.dataset['tip'] = tip
        else delete add.parentElement!.dataset['tip']
        $('ring-hint').hidden = options.hosts()
    }
    add.addEventListener('click', () => {
        const next = addition()
        if (!next) return
        setRings([...rings(), next], true)
        sync()
        options.onEdit(true)
        cards.at(-1)?.card.querySelector<HTMLButtonElement>('.ui-card-toggle')?.focus()
    })
    return {
        sync,
        removeAt,
        clearCustomAt: (index: number) => cards[index]?.controls.clearCustom(true),
        locked: (index: number) => cards[index]?.controls.locked() ?? false,
        unlock: () => cards.forEach(({ controls }) => controls.unlock()),
        clearCustom: (adoptNext = false) => cards.forEach(({ controls }) => {
            if (!controls.locked()) controls.clearCustom(adoptNext)
        }),
    }
}
