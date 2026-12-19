import {
    CURVES, CURVED_KEYS, PALETTES, STYLES, standingRing, type CurvedKey, type PaletteId, type RingSpec, type StyleId, type Swatches,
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
}

const percent = (value: number): string => `${Math.round(value * 100)}%`
const widths = (value: number): string => `${value} planet${value === 1 ? '' : 's'}`
const SHOWN: Record<CurvedKey, (value: number) => string> = {
    distance: widths, width: widths, thickness: (v) => (v ? percent(v) : 'Flat'), density: percent, scale: widths, detail: percent,
    speed: (v) => (v ? `${v > 0 ? '+' : ''}${percent(v)}` : 'Still'),
}

export const createRingCard = ({ picker, ring, setRing, hosts, tip, setTip, seededRing, seededColors, onEdit, onLock }: RingCardOptions): RingCard => {
    const card = $('ring-card')
    const style = $<HTMLSelectElement>('ring-style')
    const palette = $<HTMLSelectElement>('ring-palette')
    const on = $<HTMLInputElement>('ring-on')
    const equator = $<HTMLInputElement>('ring-equator')
    const shadow = $<HTMLInputElement>('ring-shadow')
    const roll = $<HTMLInputElement>('ring-card-roll')
    const pitch = $<HTMLInputElement>('ring-card-pitch')
    const curved = CURVED_KEYS.map((key) => ({ key, input: $<HTMLInputElement>(`ring-${key}`) }))
    const swatches = Array.from({ length: 6 }, (_, i) => $<HTMLButtonElement>(`ring-color-${i}`))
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

    const readouts = (): void => {
        const current = ring()
        if (!current) return
        for (const { key, input } of curved) showReadout(input, SHOWN[key](current[key]))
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
        on.checked = current.on
        equator.checked = current.equatorial
        shadow.checked = current.shadow
        for (const { key, input } of curved) moveSlider(input, CURVES[key].place(current[key]))
        moveSlider(roll, current.equatorial ? 0 : current.roll)
        moveSlider(pitch, pitchOf(current))
        roll.disabled = current.equatorial
        const named = (Object.keys(PALETTES) as PaletteId[]).find((id) => PALETTES[id].join() === current.colors.join())
        palette.value = seededColors().join() === current.colors.join() ? 'seeded' : named ?? 'custom'
        swatches.forEach((swatch, i) => {
            swatch.value = current.colors[i]!
            paintSwatch(swatch, `Ring 1 color ${i + 1}`, current.colors[i]!)
        })
        readouts()
        lock.apply()
    }

    $('ring-add').addEventListener('click', () => {
        setRing(seededRing(), true)
        sync()
        onEdit(true)
        $<HTMLButtonElement>('ring-remove').focus()
    })
    $('ring-remove').addEventListener('click', () => {
        picker.close()
        setRing(undefined, true)
        sync()
        onEdit(true)
        $('ring-add').focus()
    })
    $('ring-standing').addEventListener('click', () => {
        // On a leaning planet the preset locks to the equator, so the tilt and tip lean it; an upright one keeps Deep-Fold's tilt.
        const leaning = tip()
        const standing = Math.abs(leaning) < 8 ? standingRing() : { ...standingRing(), equatorial: true, roll: 0, pitch: leaning }
        setRing({ ...standing, on: ring()?.on ?? true }, true)
        sync()
        onEdit(true)
    })
    on.addEventListener('change', () => { change({ on: on.checked }) })
    shadow.addEventListener('change', () => { change({ shadow: shadow.checked }) })
    // Unlocking leaves the ring where it is: a locked ring's roll is 0, and its pitch is the tip of a body that tips.
    equator.addEventListener('change', () => {
        const current = ring()
        change({ equatorial: equator.checked, roll: 0, ...(current && { pitch: pitchOf(current) }) })
    })
    style.addEventListener('change', () => { change({ style: style.value as StyleId }) })
    palette.addEventListener('change', () => {
        if (palette.value === 'custom') return sync()
        change({ colors: palette.value === 'seeded' ? seededColors() : PALETTES[palette.value as PaletteId] })
    })
    for (const { key, input } of curved) {
        input.addEventListener('input', () => { change({ [key]: CURVES[key].read(input.valueAsNumber) }, false) })
        input.addEventListener('change', () => { change({}) })
    }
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
                    change({ colors: current.colors.map((old, at) => at === i ? color : old) as unknown as Swatches }, false)
                    paintSwatch(swatch, `Ring 1 color ${i + 1}`, color)
                },
                onCommit: () => { change({}) },
            })
        })
    })

    return { sync, locked: () => lock.locked(), unlock: () => { lock.set(false) } }
}
