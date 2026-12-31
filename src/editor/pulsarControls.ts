import { Color } from '../palette'
import type { PaletteController } from '../paletteSystem'
import {
    BEAMS, COLOR_SETS, LOOK_NAMES, SHUTTER_STEPS, STYLES, flares, hertzAt, lookOf, samePulsar, seededColors, seededPulsarLook, showHertz, snapKnob, spinPosition, stepHertz,
    type BeamId, type ColorSetId, type LookName, type NumberKnob, type PulsarKnobs, type PulsarLook, type StyleId,
} from '../tsl/pulsar/spec'
import { parseHex } from '../ui/color'
import { setAvailable } from '../ui/hint'
import { takeOffStar, wearStar, type StarWear } from '../ui/slider'
import { $, amount, degrees, moveSlider, percent, showReadout } from './controls'
import { createSectionLock } from './sectionLock'

const ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }
// From a radius to percent of a body width
const diameter = (value: number): string => `${Math.round(value * 200)}%`
const times = (value: number): string => `${value}×`
const count = (value: number): string => value === 0 ? 'None' : `${value}`
const milliseconds = (value: number): string => value === 0 ? 'Frozen' : `${Math.round(value * 1000 / SHUTTER_STEPS)} ms`

const SLIDERS: readonly (readonly [string, NumberKnob, (value: number) => string])[] = [
    ['pulsar-lean', 'lean', degrees],
    ['pulsar-star', 'star', diameter], ['pulsar-pulse', 'pulse', amount], ['pulsar-field', 'field', amount],
    ['pulsar-size', 'size', diameter], ['pulsar-thickness', 'thickness', percent], ['pulsar-twist', 'twist', amount],
    ['pulsar-arcs', 'arcs', amount], ['pulsar-beam-width', 'beamWidth', degrees], ['pulsar-beam-length', 'beamLength', amount],
    ['pulsar-grain', 'grain', amount], ['pulsar-glow', 'glow', amount], ['pulsar-wobble', 'wobble', amount], ['pulsar-wobble-speed', 'wobbleSpeed', times],
    ['pulsar-sweeps', 'sweeps', count], ['pulsar-sweep-width', 'sweepWidth', percent], ['pulsar-sweep-light', 'sweepLight', percent],
    ['pulsar-shutter', 'shutter', milliseconds],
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
    locked: () => boolean
    unlock: () => void
}

export const setupPulsarControls = (options: PulsarControlsOptions): PulsarControls => {
    const look = $<HTMLSelectElement>('pulsar-look')
    const colors = $<HTMLSelectElement>('pulsar-colors')
    const style = $<HTMLSelectElement>('pulsar-style')
    const beams = $<HTMLSelectElement>('pulsar-beams')
    const spin = $<HTMLInputElement>('pulsar-spin')
    const twist = $<HTMLInputElement>('pulsar-twist')
    const sections = ['sec-pulsar', 'sec-field', 'sec-beams'].map((id) => $(id))
    const available = (id: string, on: boolean): void => { setAvailable($<HTMLInputElement>(id), $(`${id}-hint`), on) }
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
    const lock = createSectionLock($('sec-pulsar'), () => {
        sync(true)
        options.onLock()
    }, sections.slice(1))
    const reset = $<HTMLButtonElement>('pulsar-look-reset')

    let drawings: StarWear['knobs'] | undefined
    let loading = false
    let worn = ''
    const wear = (): void => {
        const colors = options.palette().colors().map((color) => color.toHex())
        if (!drawings || worn === colors.join()) return
        worn = colors.join()
        wearStar({ colors: colors.map((color) => parseHex(color)!), knobs: drawings })
    }
    const dress = (shown: boolean): void => {
        if (!shown) {
            takeOffStar(drawings)
            worn = ''
        } else if (drawings) wear()
        else if (!loading) {
            loading = true
            void import('../ui/pulsarKnobs').then((loaded) => {
                drawings = loaded
                if (!sections[0]!.hidden) wear()
            }, (error: unknown) => {
                loading = false
                console.error('The pulsar\'s slider knobs did not load.', error)
            })
        }
    }

    const seededLook = () => ({ seed: options.seed(), ...seededPulsarLook(options.seed()), colors: seededColors(options.seed()) })

    const selects = (): void => {
        colors.value = colorSetOf()
        look.value = lookOfKnobs()
        const seeded = seededLook()
        const shaped = samePulsar(options.knobs(), seeded.knobs) && hex(seeded.colors.map((c) => Color.fromHex(c))) === hex(options.palette().colors())
        reset.disabled = look.value !== 'seeded' || shaped || lock.locked()
    }
    // Leaves the thumbs alone, so a drag doesn't jump to its snapped value.
    const readouts = (): void => {
        const knobs = options.knobs()
        for (const { input, key, show } of sliders) showReadout(input, show(knobs[key]))
        showReadout(spin, showHertz(knobs.spin))
        selects()
    }
    const sync = (shown: boolean): void => {
        for (const section of sections) section.hidden = !shown
        dress(shown)
        if (!shown) return
        const knobs = options.knobs()
        for (const { input, key } of sliders) moveSlider(input, knobs[key])
        moveSlider(spin, spinPosition(knobs.spin))
        style.value = knobs.style
        setAvailable(twist, $('pulsar-twist-hint'), knobs.style === 'lines' || knobs.style === 'coil')
        $('pulsar-style-about').textContent = STYLES[knobs.style].about
        beams.value = knobs.beams
        $('pulsar-beams-about').textContent = BEAMS[knobs.beams].about
        available('pulsar-glow', flares(knobs))
        available('pulsar-beam-width', !flares(knobs) || knobs.glow < 1)
        const wobbles = flares(knobs) || knobs.style === 'streamers'
        available('pulsar-wobble', wobbles)
        $('pulsar-wobble-speed-hint').textContent = wobbles ? 'Turn up Wobble first' : 'For Hourglass beams and Streamers'
        available('pulsar-wobble-speed', wobbles && knobs.wobble > 0)
        for (const id of ['pulsar-sweep-width', 'pulsar-sweep-light']) available(id, knobs.sweeps > 0)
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
    beams.addEventListener('change', () => { change({ beams: beams.value as BeamId }, true) })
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

    return {
        sync,
        refresh: () => {
            if (sections[0]!.hidden) return
            wear()
            selects()
        },
        locked: () => lock.locked(),
        unlock: () => { lock.set(false) },
    }
}
