import { Color } from '../palette'
import type { PaletteController } from '../paletteSystem'
import {
    COLOR_SETS, LOOK_NAMES, STYLES, hertzAt, lookOf, samePulsar, seededColors, seededPulsarLook, showHertz, snapKnob, spinPosition, stepHertz,
    type ColorSetId, type LookName, type NumberKnob, type PulsarKnobs, type PulsarLook, type StyleId,
} from '../tsl/pulsar/spec'
import { setAvailable } from '../ui/hint'
import { $, moveSlider, showReadout } from './controls'
import { createSectionLock } from './sectionLock'

const ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }
const percent = (value: number): string => `${Math.round(value * 100)}%`
const degrees = (value: number): string => `${value}°`
const amount = (value: number): string => (value ? percent(value) : 'None')
// Of one body width, which is twice the radius
const diameter = (value: number): string => `${Math.round(value * 200)}%`

const SLIDERS: readonly (readonly [string, NumberKnob, (value: number) => string])[] = [
    ['pulsar-lean', 'lean', degrees],
    ['pulsar-star', 'star', diameter], ['pulsar-pulse', 'pulse', amount], ['pulsar-field', 'field', amount],
    ['pulsar-size', 'size', diameter], ['pulsar-thickness', 'thickness', percent], ['pulsar-twist', 'twist', amount],
    ['pulsar-arcs', 'arcs', amount], ['pulsar-beam-width', 'beamWidth', degrees], ['pulsar-beam-length', 'beamLength', amount],
    ['pulsar-grain', 'grain', amount],
]

export interface PulsarControlsOptions {
    readonly knobs: () => PulsarKnobs
    readonly setKnobs: (next: PulsarKnobs, settled: boolean) => void
    readonly palette: () => PaletteController
    readonly seed: () => number
    /* `look.tip` and `look.roll` are the pose store's Tip and Tilt */
    readonly applyLook: (look: PulsarLook) => void
    readonly recolor: (colors: readonly Color[]) => void
    readonly onLock: () => void
}

export interface PulsarControls {
    sync: (shown: boolean) => void
    refresh: () => void
    /* Holds every pulsar knob and the colors */
    locked: () => boolean
    unlock: () => void
}

export const setupPulsarControls = (options: PulsarControlsOptions): PulsarControls => {
    const look = $<HTMLSelectElement>('pulsar-look')
    const colors = $<HTMLSelectElement>('pulsar-colors')
    const style = $<HTMLSelectElement>('pulsar-style')
    const spin = $<HTMLInputElement>('pulsar-spin')
    const twist = $<HTMLInputElement>('pulsar-twist')
    const sections = ['sec-pulsar', 'sec-field', 'sec-beams'].map((id) => $(id))
    const sliders = SLIDERS.map(([id, key, show]) => ({ input: $<HTMLInputElement>(id), key, show }))

    const hex = (list: readonly Color[]): string => list.map((color) => color.toHex()).join()
    const colorSetOf = (): string => {
        const held = hex(options.palette().colors())
        const named = (Object.keys(COLOR_SETS) as ColorSetId[]).find((id) => hex(COLOR_SETS[id].colors.map((c) => Color.fromHex(c))) === held)
        return named ?? (hex(seededColors(options.seed()).map((c) => Color.fromHex(c))) === held ? 'seeded' : 'custom')
    }
    const lookOfKnobs = (): string => {
        const knobs = options.knobs()
        return LOOK_NAMES.find((name) => {
            const preset = lookOf(name)
            return preset.seed === options.seed() && samePulsar(preset.knobs, knobs) && hex(preset.colors.map((c) => Color.fromHex(c))) === hex(options.palette().colors())
        }) ?? 'seeded'
    }
    // Field and Beams hold pulsar knobs too, so the Pulsar section's lock covers all three.
    const lock = createSectionLock($('sec-pulsar'), () => {
        sync(true)
        options.onLock()
    }, sections.slice(1))
    const reset = $<HTMLButtonElement>('pulsar-look-reset')
    const seededLook = () => ({ seed: options.seed(), ...seededPulsarLook(options.seed()), colors: seededColors(options.seed()) })

    const selects = (): void => {
        colors.value = colorSetOf()
        look.value = lookOfKnobs()
        // Picking Seeded again fires no change, so the button brings back the seed's pulsar.
        const seeded = seededLook()
        const shaped = samePulsar(options.knobs(), seeded.knobs) && hex(seeded.colors.map((c) => Color.fromHex(c))) === hex(options.palette().colors())
        reset.disabled = look.value !== 'seeded' || shaped || lock.locked()
    }
    // Readouts only: a dragged thumb must not jump to its snapped value.
    const readouts = (): void => {
        const knobs = options.knobs()
        for (const { input, key, show } of sliders) showReadout(input, show(knobs[key]))
        showReadout(spin, showHertz(knobs.spin))
        selects()
    }
    const sync = (shown: boolean): void => {
        for (const section of sections) section.hidden = !shown
        if (!shown) return
        const knobs = options.knobs()
        for (const { input, key } of sliders) moveSlider(input, knobs[key])
        moveSlider(spin, spinPosition(knobs.spin))
        style.value = knobs.style
        setAvailable(twist, $('pulsar-twist-hint'), knobs.style === 'lines' || knobs.style === 'coil')
        $('pulsar-style-about').textContent = STYLES[knobs.style].about
        readouts()
        lock.apply()
    }

    const change = (edit: Partial<PulsarKnobs>, settled: boolean): void => {
        options.setKnobs({ ...options.knobs(), ...edit }, settled)
        if (settled) sync(true)
        else readouts()
    }
    for (const { input, key } of sliders) {
        input.addEventListener('input', () => { change({ [key]: snapKnob(key, input.valueAsNumber) }, false) })
        input.addEventListener('change', () => { change({}, true) })
    }
    spin.addEventListener('input', () => { change({ spin: hertzAt(spin.valueAsNumber) }, false) })
    spin.addEventListener('change', () => { change({}, true) })
    // One arrow step often rounds to the same rate, and settling would pull the thumb back.
    spin.addEventListener('keydown', (event) => {
        const way = ARROWS[event.key]
        if (!way) return
        event.preventDefault()
        change({ spin: stepHertz(options.knobs().spin, way) }, true)
    })
    style.addEventListener('change', () => { change({ style: style.value as StyleId }, true) })
    look.addEventListener('change', () => {
        options.applyLook(look.value === 'seeded' ? seededLook() : lookOf(look.value as LookName))
        sync(true)
    })
    reset.addEventListener('click', () => {
        options.applyLook(seededLook())
        sync(true)
        look.focus()
    })
    colors.addEventListener('change', () => {
        const id = colors.value
        if (id === 'custom') return selects()
        const set = id === 'seeded' ? seededColors(options.seed()) : COLOR_SETS[id as ColorSetId].colors
        options.recolor(set.map((c) => Color.fromHex(c)))
        sync(true)
    })

    return { sync, refresh: () => { if (!sections[0]!.hidden) selects() }, locked: () => lock.locked(), unlock: () => { lock.set(false) } }
}
