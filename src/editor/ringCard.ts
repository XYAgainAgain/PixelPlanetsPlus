import {
    CURVES, CURVED_KEYS, MATCH_PLANET_SPEED, braidStrands, isRocky, matchesPlanet, PALETTES, STYLES, type CurvedKey, type PaletteId, type RingSpec, type StyleId, type Swatches,
} from '../tsl/ring/spec'
import type { ColorPicker } from '../ui/colorPicker'
import { setupCard } from '../ui/sections'
import { paintSwatch } from '../ui/swatch'
import { $, moveSlider, showReadout, type OnEdit } from './controls'
import { createSectionLock } from './sectionLock'

export interface RingCardOptions {
    readonly picker: ColorPicker
    readonly ring: () => RingSpec | undefined
    /* settled: false mid-drag */
    readonly setRing: (ring: RingSpec | undefined, settled: boolean) => void
    readonly hosts: () => boolean
    // Degrees. A locked ring's pitch slider moves the tip.
    readonly tip: () => number
    readonly setTip: (tip: number, settled: boolean) => void
    readonly planetSpeed: () => number
    readonly isSeeded: (colors: Swatches) => boolean
    readonly seededRing: () => RingSpec
    readonly seededColors: () => Swatches
    readonly onEdit: OnEdit
    readonly onLock: (locked: boolean) => void
}

export interface RingCard {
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

export const createRingCard = ({ picker, ring, setRing, hosts, tip, setTip, planetSpeed, isSeeded, seededRing, seededColors, onEdit, onLock }: RingCardOptions): RingCard => {
    const card = $('ring-card')
    const style = $<HTMLSelectElement>('ring-style')
    const palette = $<HTMLSelectElement>('ring-palette')
    const on = $<HTMLInputElement>('ring-on')
    const equator = $<HTMLInputElement>('ring-equator')
    const shadow = $<HTMLInputElement>('ring-shadow')
    const shape = $<HTMLInputElement>('ring-shape')
    const roll = $<HTMLInputElement>('ring-card-roll')
    const pitch = $<HTMLInputElement>('ring-card-pitch')
    const curved = CURVED_KEYS.map((key) => ({ key, input: $<HTMLInputElement>(`ring-${key}`) }))
    const swatches = Array.from({ length: 6 }, (_, i) => $<HTMLButtonElement>(`ring-color-${i}`))
    const customOption = new Option('Custom', 'custom')
    let customColors: Swatches | null = null
    // True at boot and after loading a link, so an unmatched ring palette becomes Custom once.
    let adoptCustom = true
    setupCard(card)
    const lock = createSectionLock(card, (locking) => {
        if (locking) picker.close()
        sync()
        onLock(locking)
    })

    const change = (edit: Partial<RingSpec>, settled = true): void => {
        const current = ring()
        if (!current) return
        setRing({ ...current, ...edit }, settled)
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
        const match = seededColors().join() === colors.join() ? 'seeded' : named ?? (lock.locked() && isSeeded(colors) ? 'seeded' : null)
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
        $<HTMLButtonElement>('ring-add').disabled = !host || current !== undefined
        $('ring-hint').hidden = host
        card.hidden = !host || !current
        if (!current || !host) return
        const info = STYLES[current.style]
        style.value = current.style
        $('ring-style-about').textContent = info.about
        $('ring-scale-label').textContent = info.scaleIs
        $('ring-detail-label').textContent = info.detailIs
        const scaleTip = $('ring-scale-tip')
        const detailTip = $('ring-detail-tip')
        const customScale = SCALE_TIPS[current.style]
        const customDetail = DETAIL_TIPS[current.style]
        scaleTip.dataset['tip'] = customScale ?? 'ringScale'
        detailTip.dataset['tip'] = customDetail ?? 'ringDetail'
        scaleTip.setAttribute('aria-label', customScale ? `About ${info.scaleIs}` : 'About Scale')
        detailTip.setAttribute('aria-label', customDetail ? `About ${info.detailIs}` : 'About Detail')
        on.checked = current.on
        equator.checked = current.equatorial
        shadow.checked = current.shadow
        for (const { key, input } of curved) moveSlider(input, CURVES[key].place(current[key]))
        $('ring-shape-field').hidden = !isRocky(current.style)
        moveSlider(shape, Math.round(current.shape * 100))
        moveSlider(roll, current.equatorial ? 0 : current.roll)
        moveSlider(pitch, pitchOf(current))
        roll.disabled = current.equatorial
        pitch.disabled = current.equatorial
        showPalette(current.colors)
        swatches.forEach((swatch, i) => {
            swatch.value = current.colors[i]!
            paintSwatch(swatch, `Ring 1 color ${i + 1}`, current.colors[i]!)
        })
        readouts()
        lock.apply()
    }

    $('ring-add').addEventListener('click', () => {
        adoptCustom = false
        setRing(seededRing(), true)
        sync()
        onEdit(true)
        $<HTMLButtonElement>('ring-remove').focus()
    })
    $('ring-remove').addEventListener('click', () => {
        picker.close()
        customColors = null
        adoptCustom = false
        setRing(undefined, true)
        sync()
        onEdit(true)
        $('ring-add').focus()
    })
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
                title: `Ring 1 color ${i + 1}`, color: swatch.value, reset, quickPicks: ring()?.colors ?? [],
                onChange: (color) => {
                    const current = ring()
                    if (!current) return
                    const colors = current.colors.map((old, at) => at === i ? color : old) as unknown as Swatches
                    customColors = colors
                    change({ colors }, false)
                    paintSwatch(swatch, `Ring 1 color ${i + 1}`, color)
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
