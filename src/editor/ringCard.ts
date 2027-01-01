import {
    CURVES, CURVED_KEYS, MATCH_PLANET_SPEED, RING_UNITS, outerEdge, braidStrands, defaultRing, isDisk, isRocky, matchesPlanet, PALETTES, STYLES, type CurvedKey, type DiskRing, type HostSize, type PaletteId, type RingSpec, type StyleId, type Swatches,
} from '../tsl/ring/spec'
import { BROWSER_STILL_LIMIT } from '../export/preflight'
import { DISK_KNOBS, DISK_KNOB_IDS, DISK_LOOKS, DISK_LOOK_IDS, diskKnobs, followDisk, withDiskKnobs, type DiskKnobId, type DiskLookId } from '../tsl/disk/spec'
import { snap } from '../tsl/star/follow'
import { MAX_RINGS, RING_LIMITS } from '../tsl/settings'
import { setDescribed, setText } from '../ui/dom'
import { setupSelects } from '../ui/select'
import { parseHex } from '../ui/color'
import { setupSliders, teardownSliders, wearRing, type StarWear } from '../ui/slider'
import type { ColorPicker } from '../ui/colorPicker'
import { setupCard } from '../ui/sections'
import { paintSwatch } from '../ui/swatch'
import { $, amount, degrees, fieldMarkup, moveSlider, percent, showReadout, type OnEdit } from './controls'
import { createSectionLock } from './sectionLock'

interface RingCardOptions {
    readonly card: HTMLElement
    readonly number: () => number
    readonly remove: () => void
    readonly cap: (key: CurvedKey | 'shape', current: RingSpec) => number
    readonly accepts: (ring: RingSpec) => boolean
    // In steps of its slider
    readonly widestDisk: (ring: DiskRing) => number
    readonly diskTaken: () => boolean
    readonly standingDisk: (look?: DiskLookId, ring?: RingSpec) => DiskRing
    readonly picker: ColorPicker
    readonly ring: () => RingSpec | undefined
    readonly setRing: (ring: RingSpec, settled: boolean) => void
    // What the ring circles, or a new one would; null if the type takes none
    readonly host: (ring?: RingSpec) => 'planet' | 'star' | 'orbit' | 'hole' | null
    // Horizon radii in a planet's width
    readonly horizons: () => number
    /* null outside a group; `no` says why a place can't take the ring */
    readonly places: (index: number) => readonly RingPlace[] | null
    /* Why a ring of a group doesn't show, or null */
    readonly missing: (index: number) => string | null
    // Degrees, of what the ring circles
    readonly tip: (ring?: RingSpec) => number
    /* Whether the phase falls */
    readonly planetBack: () => boolean
    readonly isSeeded: (ring: RingSpec) => boolean
    readonly seededColors: (ring?: RingSpec) => Swatches
    readonly onEdit: OnEdit
    readonly onLock: (locked: boolean) => void
}

export interface RingPlace { readonly id: string, readonly label: string, readonly no: string | null }

interface RingCard {
    sync: () => void
    locked: () => boolean
    unlock: () => void
    setLock: (locked: boolean) => void
    clearCustom: (adoptNext?: boolean) => void
}

const widths = (value: number, host: string): string => `${value} ${host}${value === 1 ? '' : 's'}`
const SHOWN: Record<Exclude<CurvedKey, 'speed'>, (value: number, host: string) => string> = {
    distance: widths, width: widths, thickness: (v) => (v ? percent(v) : 'Flat'), density: percent, scale: widths, detail: percent,
}
const SCALE_TIPS: Partial<Record<StyleId, string>> = { braid: 'braidScale', ice: 'iceScale' }
const DETAIL_TIPS: Partial<Record<StyleId, string>> = { braid: 'braidDetail', ice: 'iceDetail' }

const minus = (text: string): string => text.replace('-', '−')
const count = (value: number): string => (value ? String(value) : 'None')
const READ_DISK: Record<DiskKnobId, (value: number) => string> = {
    width: (v) => `${v.toFixed(2)} radii`, thickness: (v) => (v ? percent(v) : 'Flat'), density: percent, detail: percent, arms: count, gaps: amount, planets: count,
    speed: (v) => (v ? `${minus(v.toFixed(2))} turns a loop` : 'Still'),
    pitch: (v) => minus(degrees(v)),
}
// Drawings in ui/ringKnobs.ts
const SCALE_ART: Readonly<Record<StyleId, string>> = { classic: 'swirl', dust: 'swirl', bands: 'lane', braid: 'strand', rubble: 'rock', broken: 'rock', ice: 'wake', disk: 'swirl' }
const DETAIL_ART: Readonly<Record<StyleId, string>> = { classic: 'edge', dust: 'wisp', bands: 'lane', braid: 'strand', rubble: 'rock', broken: 'rock', ice: 'glint', disk: 'edge' }
const loadOnce = <T>(load: () => Promise<T>) => {
    let loads: Promise<boolean> | undefined
    const art = {
        now: undefined as T | undefined,
        /* false on a failure, which the next call tries again */
        load: (): Promise<boolean> => loads ??= load().then((loaded) => {
            art.now = loaded
            return true
        }, (error: unknown) => {
            loads = undefined
            console.error('The ring card\'s slider knobs did not load.', error)
            return false
        }),
    }
    return art
}
const ringArt = loadOnce(() => import('../ui/ringKnobs'))
const diskArt = loadOnce((): Promise<StarWear['knobs']> => import('../ui/starKnobs'))
// Slider art until ui/starKnobs.ts loads
const DISK_SLIDERS = { width: 'orbit', thickness: 'clouds', density: 'nebula', detail: 'lava', arms: 'tilt', gaps: 'globe', planets: 'orbit', speed: 'tilt' } as const
type DiskSlider = keyof typeof DISK_SLIDERS
const DISK_SLIDER_IDS = DISK_KNOB_IDS.filter((id): id is DiskSlider => id !== 'pitch')

const createRingCard = ({ card, number, remove, cap, accepts, widestDisk, diskTaken, standingDisk, picker, ring, setRing, host, places, missing, tip, horizons, planetBack, isSeeded, seededColors, onEdit, onLock }: RingCardOptions): RingCard => {
    const field = <T extends HTMLElement = HTMLElement>(id: string): T => $(card.id + '-' + id)
    const style = field<HTMLSelectElement>('ring-style')
    const styles = [...style.options]
    const palette = field<HTMLSelectElement>('ring-palette')
    const on = field<HTMLInputElement>('ring-on')
    const equator = field<HTMLInputElement>('ring-equator')
    const shadow = field<HTMLInputElement>('ring-shadow')
    const shape = field<HTMLInputElement>('ring-shape')
    const roll = field<HTMLInputElement>('ring-card-roll')
    const pitch = field<HTMLInputElement>('ring-card-pitch')
    const curved = CURVED_KEYS.map((key) => ({ key, input: field<HTMLInputElement>(`ring-${key}`) }))
    const swatches = Array.from({ length: 6 }, (_, i) => field<HTMLButtonElement>(`ring-color-${i}`))
    const diskFields = field('ring-disk-fields')
    const diskId = (id: string): string => `${card.id}-disk-${id}`
    diskFields.innerHTML = fieldMarkup(diskId('look'), 'Look', `<select id="${diskId('look')}" class="ui-select" autocomplete="off">${
        DISK_LOOK_IDS.map((id) => `<option value="${id}">${DISK_LOOKS[id].label}</option>`).join('')}</select>`, 'disk-look')
        + DISK_SLIDER_IDS.map((id) => {
            const { label, range: [low, high, step] } = DISK_KNOBS[id]
            return fieldMarkup(diskId(id), label, `<div class="ui-slider" data-planet="${DISK_SLIDERS[id]}" data-star="disk-${id}"${low < 0 ? ' data-center' : ''}${(high - low) / step <= 12 ? ' data-notches' : ''}>
                <input id="${diskId(id)}" type="range" min="${low}" max="${high}" step="${step}" autocomplete="off"></div>`, `disk-${id}`)
        }).join('')
    const diskLook = $<HTMLSelectElement>(diskId('look'))
    const diskInputs = DISK_SLIDER_IDS.map((id) => {
        const input = $<HTMLInputElement>(diskId(id))
        input.closest('.ui-field')!.querySelector('.ui-row-end')!.innerHTML = `<output id="${diskId(id)}-value" class="ui-readout" for="${diskId(id)}"></output>`
        return { id, input }
    })
    const customOption = new Option('Custom', 'custom')
    let customColors: Swatches | null = null
    // The last set that Colors named
    let named: Swatches | null = null
    // True at boot and after a link, so an unmatched palette becomes Custom once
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
        if (current) replace({ ...current, ...edit }, settled)
    }
    const replace = (next: RingSpec, settled: boolean): void => {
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

    const tipped = (current: RingSpec): number | null => current.equatorial && !isDisk(current) ? tip(current) : null
    const pitchOf = (current: RingSpec): number => tipped(current) ?? current.pitch

    // At rising phase, negative ring speed turns clockwise (↻).
    const showRotation = (input: HTMLInputElement, value: number): void => {
        if (matchesPlanet(value)) {
            showReadout(input, `Matches ${host(ring()) === 'hole' ? 'disk' : host(ring())}`)
            return
        }
        const effective = planetBack() ? -value : value
        const amount = percent(Math.abs(value))
        $(`${input.id}-value`).textContent = value === 0 ? '0' : `${effective < 0 ? '↻' : '↺'} ${amount}`
        input.setAttribute('aria-valuetext', value === 0 ? '0, still' : `${amount}, ${effective < 0 ? 'clockwise' : 'counterclockwise'}`)
    }

    const showPalette = (colors: Swatches): void => {
        const fixed = (Object.keys(PALETTES) as PaletteId[]).find((id) => PALETTES[id].join() === colors.join())
        const match = seededColors(ring()).join() === colors.join() ? 'seeded' : fixed ?? (lock.locked() && isSeeded(ring()!) ? 'seeded' : null)
        if (match !== null) named = colors
        else if (adoptCustom) customColors = colors
        adoptCustom = false
        const showCustom = customColors !== null || match === null
        if (showCustom && !customOption.parentElement) palette.append(customOption)
        else if (!showCustom && customOption.parentElement) customOption.remove()
        palette.value = match ?? 'custom'
    }

    const ringSliders = card.querySelectorAll<HTMLElement>('.ui-slider[data-ring]')
    const diskSliders = diskFields.querySelectorAll<HTMLElement>('.ui-slider')
    let worn = ''
    const dress = (): void => {
        const current = ring()
        const art = ringArt.now
        if (!current || !art) return
        const { style: id, colors } = current
        const onStar = host(current) === 'star'
        const diskSet = isDisk(current) && !onStar ? diskArt.now : undefined
        const next = `${id} ${colors.join()} ${onStar} ${diskSet !== undefined}`
        if (worn === next) return
        worn = next
        field('ring-scale').closest<HTMLElement>('.ui-slider')!.dataset['ring'] = `scale-${SCALE_ART[id]}`
        field('ring-detail').closest<HTMLElement>('.ui-slider')!.dataset['ring'] = `detail-${DETAIL_ART[id]}`
        const packed = colors.map((color) => parseHex(color)!)
        wearRing(ringSliders, { colors: packed, knobs: art, ...(onStar && isDisk(current) && { fromStar: art.starToRing }) })
        wearRing(diskSliders, diskSet ? art.diskWear(diskSet, packed) : null)
    }
    let waiting = false
    const loadArt = (): void => {
        const current = ring()
        if (waiting || !current) return
        const missing = [ringArt, ...(isDisk(current) && host(current) !== 'star' ? [diskArt] : [])].filter(({ now }) => !now)
        if (!missing.length) return
        waiting = true
        void Promise.all(missing.map((art) => art.load())).then((loaded) => {
            waiting = false
            dress()
            // The ring may have become a Disk in the meantime
            if (loaded.every(Boolean)) loadArt()
        })
    }
    const readouts = (): void => {
        const current = ring()
        if (!current) return
        dress()
        if (isDisk(current)) {
            const knobs = diskKnobs(current)
            for (const { id, input } of diskInputs) showReadout(input, READ_DISK[id](knobs[id]))
        }
        for (const { key, input } of curved) {
            if (key === 'speed') showRotation(input, current.speed)
            else if (key === 'detail' && current.style === 'braid') showReadout(input, String(braidStrands(current.detail)))
            else if (host(current) === 'hole' && SHOWN[key] === widths) showReadout(input, `${(current[key] * horizons()).toFixed(1)}×`)
            else showReadout(input, SHOWN[key](current[key], host(current)!))
        }
        showReadout(shape, current.shape === 0 ? 'Rounded' : current.shape === 1 ? 'Sharp' : percent(current.shape))
        showReadout(roll, `${current.equatorial ? 0 : current.roll}°`)
        showReadout(pitch, isDisk(current) ? READ_DISK.pitch(current.pitch) : `${pitchOf(current)}°`)
    }

    let circles: HTMLSelectElement | null = null
    const showPlaces = (current: RingSpec): void => {
        const choices = places(number() - 1)
        const id = `${card.id}-ring-circles`
        if (choices && !circles) {
            field('ring-style').closest('.ui-field')!.insertAdjacentHTML('beforebegin', fieldMarkup(id, 'Circles', `<select id="${id}" class="ui-select" autocomplete="off"></select>`, 'ringCircles'))
            circles = $<HTMLSelectElement>(id)
            setupSelects(circles.parentElement!)
            circles.addEventListener('change', () => { change({ circles: circles!.value }) })
        }
        if (!circles) return
        circles.closest<HTMLElement>('.ui-field')!.hidden = !choices
        if (!choices) return
        const key = choices.map(({ id: place, no }) => `${place} ${no}`).join()
        if (circles.dataset['key'] !== key) {
            circles.dataset['key'] = key
            circles.replaceChildren(...choices.map(({ id: place, label, no }) => Object.assign(new Option(label, place), { disabled: no !== null && place !== current.circles })))
        }
        circles.value = current.circles ?? ''
        const text = [missing(number() - 1), ...choices.filter(({ id: place }) => place !== current.circles).map(({ no }) => no)].filter(Boolean).join(' ')
        const hint = $(`${id}-hint`)
        setText(hint, text)
        hint.hidden = !text
        setDescribed(circles, hint.id, !!text)
    }
    const sync = (): void => {
        const current = ring()
        const body = host(current)
        card.hidden = !body || !current
        if (!current || !body) return
        const label = 'Ring ' + number()
        card.setAttribute('aria-label', label)
        setText(card.querySelector('[data-part="toggle"] span')!, label)
        on.setAttribute('aria-label', 'Show ' + label)
        card.querySelector('.ui-swatches')!.setAttribute('aria-label', label + ' colors')
        field('ring-remove').setAttribute('aria-label', 'Remove ' + label)
        card.querySelector('[data-part="lock"]')!.setAttribute('aria-label', 'Lock ' + label)
        showPlaces(current)
        const info = STYLES[current.style]
        const disk = isDisk(current) ? current : null
        styles.find(({ value }) => value === 'disk')!.disabled = !disk && diskTaken()
        const offered = body === 'hole' ? styles.filter(({ value }) => value !== 'disk') : styles
        if (style.options.length !== offered.length) style.replaceChildren(...offered)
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
        field('ring-shadow-field').hidden = body !== 'planet'
        for (const { key, input } of curved) {
            input.max = String(cap(key, current))
            moveSlider(input, CURVES[key].place(current[key]))
        }
        shape.max = String(cap('shape', current))
        field('ring-shape-field').hidden = !isRocky(current.style)
        moveSlider(shape, Math.round(current.shape * 100))
        diskFields.hidden = !disk
        for (const part of card.querySelectorAll<HTMLElement>('[data-part="sheet"]')) part.hidden = disk !== null
        // A star sets where its Disk starts and what palette it wears
        for (const id of ['ring-distance-field', 'ring-colors-field']) field(id).hidden = disk !== null && body === 'star'
        field('ring-card-pitch').closest('.ui-field')!.querySelector<HTMLElement>('.ui-tip')!.dataset['tip'] = disk ? 'disk-pitch' : 'ringCardPitch'
        if (disk) {
            const knobs = diskKnobs(disk)
            diskLook.value = disk.disk.look
            for (const { id, input } of diskInputs) {
                if (id === 'width') input.max = String(widestDisk(disk) * DISK_KNOBS.width.range[2])
                moveSlider(input, knobs[id])
            }
        }
        moveSlider(roll, current.equatorial ? 0 : current.roll)
        moveSlider(pitch, pitchOf(current))
        roll.disabled = current.equatorial
        pitch.disabled = tipped(current) !== null
        showPalette(current.colors)
        swatches.forEach((swatch, i) => {
            swatch.value = current.colors[i]!
            paintSwatch(swatch, `Ring ${number()} color ${i + 1}`, current.colors[i]!)
        })
        readouts()
        loadArt()
        lock.apply()
    }

    field('ring-remove').addEventListener('click', remove)
    on.addEventListener('change', () => { change({ on: on.checked }) })
    shadow.addEventListener('change', () => { change({ shadow: shadow.checked }) })
    equator.addEventListener('change', () => {
        const current = ring()
        if (!current) return
        const [low, high] = RING_LIMITS.pitch
        if (isDisk(current)) return change({ equatorial: equator.checked, roll: 0, pitch: equator.checked ? 0 : Math.min(high, Math.max(low, tip(current) + current.pitch)) })
        change({ equatorial: equator.checked, roll: 0, ...(equator.checked && { speed: MATCH_PLANET_SPEED }), pitch: pitchOf(current) })
    })
    style.addEventListener('change', () => {
        const current = ring()
        const next = style.value as StyleId
        if (!current) return
        const { on: shown, shadow: casts, equatorial, roll: rolled, pitch: pitched, seed, colors } = current
        const onStar = host(current) === 'star'
        const { circles } = current
        if (next === 'disk') {
            const disk = standingDisk(undefined, current)
            replace({ ...disk, on: shown, shadow: casts, equatorial, roll: rolled, ...(!equatorial && { pitch: pitched }), ...(!onStar && { colors }) }, true)
        } else if (isDisk(current)) {
            replace({ ...defaultRing(), style: next, on: shown, shadow: casts, equatorial, roll: rolled, ...(!equatorial && { pitch: pitched }), seed, colors: onStar ? seededColors(current) : colors, ...(circles && { circles }) }, true)
        } else change({ style: next })
    })
    const editDisk = (edit: (disk: DiskRing) => RingSpec, settled: boolean): void => {
        const current = ring()
        if (current && isDisk(current)) replace(edit(current), settled)
    }
    diskLook.addEventListener('change', () => {
        editDisk((disk) => followDisk(disk, standingDisk(disk.disk.look, disk), standingDisk(diskLook.value as DiskLookId, disk)), true)
    })
    for (const { id, input } of diskInputs) {
        input.addEventListener('input', () => { editDisk((disk) => withDiskKnobs(disk, { [id]: snap(input.valueAsNumber, DISK_KNOBS[id].range) }), false) })
        input.addEventListener('change', () => { change({}) })
    }
    palette.addEventListener('change', () => {
        if (palette.value === 'custom') {
            if (customColors) change({ colors: customColors })
            else sync()
            return
        }
        change({ colors: palette.value === 'seeded' ? seededColors(ring()) : PALETTES[palette.value as PaletteId] })
    })
    for (const { key, input } of curved) {
        input.addEventListener('input', () => { change({ [key]: CURVES[key].read(input.valueAsNumber) }, false) })
        input.addEventListener('change', () => { change({}) })
    }
    shape.addEventListener('input', () => { change({ shape: shape.valueAsNumber / 100 }, false) })
    shape.addEventListener('change', () => { change({}) })
    roll.addEventListener('input', () => { change({ roll: roll.valueAsNumber % 360 }, false) })
    pitch.addEventListener('input', () => { change({ pitch: pitch.valueAsNumber }, false) })
    for (const input of [roll, pitch]) input.addEventListener('change', () => { change({}) })
    swatches.forEach((swatch, i) => {
        swatch.addEventListener('click', () => {
            const reset = (named ?? seededColors(ring()))[i]!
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
        setLock: lock.set,
        clearCustom: (adoptNext = false) => {
            customColors = null
            adoptCustom = adoptNext
        },
    }
}


type RingCardsOptions = Omit<RingCardOptions, 'card' | 'number' | 'remove' | 'cap' | 'accepts' | 'widestDisk' | 'diskTaken' | 'ring' | 'setRing'> & {
    rings: () => readonly RingSpec[]
    setRings: (rings: readonly RingSpec[], settled: boolean) => void
    newRing: (index: number) => RingSpec
    // The body that the last ring circles
    size: () => HostSize & { readonly pixels: number }
    // Art pixels across the body's frame, bare or with just this ring
    frame: (ring?: RingSpec) => number
}

export const createRingCards = ({ rings, setRings, newRing, size, frame, ...options }: RingCardsOptions) => {
    const template = $<HTMLTemplateElement>('ring-card-template')
    const list = $('ring-cards')
    const add = $<HTMLButtonElement>('ring-add')
    const cards: { card: HTMLElement, controls: RingCard }[] = []
    let serial = 0
    const limit = (): number => Math.max(BROWSER_STILL_LIMIT, frame())
    const fits = (next: readonly RingSpec[]): boolean => next.every((ring) => frame(ring) <= limit())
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
        if (!options.host() || worn.length >= MAX_RINGS) return null
        let next = newRing(worn.length)
        const last = worn.at(-1)
        if (last && !isDisk(next)) {
            const host = size()
            const distance = Math.ceil((outerEdge(last, host) - host.radius + 0.1) * RING_UNITS) / RING_UNITS
            if (distance > RING_LIMITS.distance[1]) return null
            next = { ...next, distance, width: 0.4, equatorial: last.equatorial, roll: last.roll, pitch: last.pitch, ...(last.circles && { circles: last.circles }) }
            if (!fits([...worn, next])) {
                const width = lastFit(CURVES.width.place(next.width), (position) =>
                    fits([...worn, { ...next, width: CURVES.width.read(position) }]))
                next = { ...next, width: CURVES.width.read(width) }
            }
        }
        return fits([...worn, next]) ? next : null
    }
    /* Keeps each lock on its ring; `sync` drops from the end */
    const removeAt = (index: number): void => {
        options.picker.close()
        const [removed] = cards.splice(index, 1)
        if (!removed) return
        teardownSliders(removed.card)
        removed.card.remove()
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
            accepts: (ring) => frame(ring) <= Math.max(limit(), frame(rings()[index()]!)),
            widestDisk: (disk) => {
                const [, most, step] = DISK_KNOBS.width.range
                return Math.max(Math.round(diskKnobs(disk).width / step), lastFit(Math.round(most / step), (steps) => frame(withDiskKnobs(disk, { width: steps * step })) <= limit()))
            },
            diskTaken: () => rings().some((ring, i) => i !== index() && isDisk(ring) && ring.circles === rings()[index()]?.circles),
            cap: (key, current) => {
                if (key !== 'distance' && key !== 'width' && key !== 'thickness' && key !== 'scale' && key !== 'shape') return 1000
                const position = key === 'shape' ? Math.round(current.shape * 100) : CURVES[key].place(current[key])
                const read = key === 'shape' ? (step: number) => step / 100 : CURVES[key].read
                if (key === 'shape' && !isRocky(current.style)) return 100
                return Math.max(position, lastFit(key === 'shape' ? 100 : 1000,
                    (step) => frame({ ...current, [key]: read(step) }) <= limit()))
            },
            setRing: (ring, settled) => {
                const restyled = ring.style !== rings()[index()]?.style
                setRings(replace(index(), ring), settled)
                // Each card's Disk option depends on the others
                if (restyled) for (const other of cards) if (other.controls !== controls) other.controls.sync()
            },
        })
        cards.push({ card, controls })
    }

    const sync = (): void => {
        while (cards.length < rings().length) mount()
        while (cards.length > rings().length) removeAt(cards.length - 1)
        for (const { controls } of cards) controls.sync()
        add.disabled = addition() === null
        const tip = !options.host() ? 'addRingUnavailable' : rings().length >= MAX_RINGS ? 'addRingLimit'
            : add.disabled ? 'addRingFit' : 'addRing'
        add.dataset['tip'] = tip
        if (add.disabled) add.parentElement!.dataset['tip'] = tip
        else delete add.parentElement!.dataset['tip']
        $('ring-hint').hidden = options.host() !== null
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
        locks: (): readonly boolean[] => cards.map(({ controls }) => controls.locked()),
        setLocks: (locked: readonly boolean[]) => cards.forEach(({ controls }, i) => controls.setLock(locked[i] ?? false)),
        clearCustom: (adoptNext = false) => cards.forEach(({ controls }) => {
            if (!controls.locked()) controls.clearCustom(adoptNext)
        }),
    }
}
