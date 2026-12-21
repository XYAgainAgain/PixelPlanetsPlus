import { Color } from '../palette'
import type { PaletteController } from '../paletteSystem'
import { sameLights } from '../export/sceneLook'
import type { LightSource, PlanetKnobs } from '../tsl/settings'
import { sameRing } from '../tsl/ring/spec'
import {
    DEFAULT_GAS, GAS_PALETTES, GAS_PRESETS, GAS_PRESET_NAMES, presetLights, sameGas, seededGasColors, snapGas,
    type GasKey, type GasKnobs, type GasPaletteId, type GasPreset, type GasPresetName, type GasSection,
} from '../tsl/planets/gasGiantSpec'
import { $, moveSlider, showReadout } from './controls'
import { createSectionLock } from './sectionLock'

const percent = (value: number): string => `${Math.round(value * 100)}%`
const degrees = (value: number): string => `${value}°`
const amount = (value: number): string => (value ? percent(value) : 'None')

const SLIDERS: readonly (readonly [string, Exclude<GasKey, 'poleSides'>, (value: number) => string])[] = [
    ['gas-banding', 'banding', percent], ['gas-bands', 'bands', String], ['gas-curl', 'curl', percent],
    ['gas-swirls', 'swirls', percent], ['gas-swirl-size', 'swirlSize', percent], ['gas-streaks', 'streaks', percent],
    ['gas-contrast', 'contrast', percent], ['gas-haze', 'haze', amount], ['gas-storm', 'storm', amount],
    ['gas-storm-lat', 'stormLat', degrees], ['gas-storm-lon', 'stormLon', degrees], ['gas-ovals', 'ovals', amount], ['gas-pole', 'pole', amount],
]

export interface GasControlsOptions {
    readonly knobs: () => PlanetKnobs
    readonly setGas: (next: GasKnobs, settled: boolean) => void
    readonly palette: () => PaletteController
    readonly seed: () => number
    // Degrees
    readonly tilt: () => number
    readonly tip: () => number
    readonly cover: () => number | null
    readonly lights: () => readonly LightSource[]
    readonly standingLight: () => LightSource['position']
    readonly applyPreset: (preset: GasPreset) => void
    readonly applySeeded: () => void
    /* Whether applySeeded would change anything it may write */
    readonly seededDiffers: () => boolean
    readonly recolor: (colors: readonly Color[]) => void
    readonly onLock: () => void
}

export interface GasControls {
    sync: (shown: boolean) => void
    refresh: () => void
    locked: (section: GasSection) => boolean
    /* A link brings its own values. */
    unlock: () => void
}

export const setupGasControls = (options: GasControlsOptions): GasControls => {
    const preset = $<HTMLSelectElement>('gas-preset')
    const colors = $<HTMLSelectElement>('gas-colors')
    const sides = $<HTMLSelectElement>('gas-pole-sides')
    const sections = ['sec-gas', 'sec-bands', 'sec-storms'].map((id) => $(id))
    const sliders = SLIDERS.map(([id, key, show]) => ({ input: $<HTMLInputElement>(id), key, show }))
    const gas = (): GasKnobs => options.knobs().gas ?? DEFAULT_GAS

    const hex = (list: readonly string[] | readonly Color[]): string =>
        list.map((color) => typeof color === 'string' ? Color.fromHex(color).toHex() : color.toHex()).join()
    // The trailing three palette slots belong to the atmosphere layer.
    const gasColors = (): readonly Color[] => options.palette().colors().slice(0, GAS_PALETTES.sand.length)
    const colorsOf = (): string => {
        const held = hex(gasColors())
        const named = (Object.keys(GAS_PALETTES) as GasPaletteId[]).find((id) => hex(GAS_PALETTES[id]) === held)
        return named ?? (hex(seededGasColors(options.seed())) === held ? 'seeded' : 'custom')
    }
    // Seeded: everything matches but the seed, or colors the current seed picked.
    const presetOf = (): { name: GasPresetName, seeded: boolean } | null => {
        const knobs = options.knobs()
        const held = hex(gasColors())
        const seeded = hex(seededGasColors(options.seed())) === held
        const shaped = GAS_PRESET_NAMES.filter((name) => {
            const picked: GasPreset = GAS_PRESETS[name]
            return sameGas(picked.gas, gas()) && picked.scale === knobs.scale && picked.detail === knobs.detail
                && picked.cover === options.cover() && picked.tilt === options.tilt() && picked.tip === options.tip()
                && (knobs.rings?.length ?? 0) <= 1 && sameRing(picked.ring, knobs.rings?.[0] ?? null, { tip: options.tip() })
                && sameLights(presetLights(picked, options.standingLight()), options.lights())
        })
        const named = (name: GasPresetName): string => hex(GAS_PALETTES[GAS_PRESETS[name].colors])
        const exact = shaped.find((name) => GAS_PRESETS[name].seed === options.seed() && named(name) === held)
        if (exact) return { name: exact, seeded: false }
        const near = shaped.find((name) => seeded || named(name) === held)
        return near ? { name: near, seeded: true } : null
    }

    const reset = $<HTMLButtonElement>('gas-preset-reset')
    const locks = sections.map((section) => createSectionLock(section, () => {
        sync(true)
        options.onLock()
    }))
    const lockOf = (section: GasSection) => locks[(['gas', 'bands', 'storms'] as const).indexOf(section)]!

    const selects = (): void => {
        colors.value = colorsOf()
        const found = presetOf()
        for (const option of preset.options) option.text = option.value === found?.name && found.seeded ? `${option.value} (seeded)` : option.value === 'seeded' ? 'Seeded' : option.value
        preset.value = found?.name ?? 'seeded'
        // Picking Seeded again fires no change, so the button brings back the seed's giant.
        reset.disabled = preset.value !== 'seeded' || lockOf('gas').locked() || !options.seededDiffers()
    }
    const readouts = (): void => {
        const current = gas()
        for (const { input, key, show } of sliders) showReadout(input, show(current[key]))
        selects()
    }
    const sync = (shown: boolean): void => {
        for (const section of sections) section.hidden = !shown
        if (!shown) return
        const current = gas()
        for (const { input, key } of sliders) moveSlider(input, current[key])
        sides.value = String(current.poleSides)
        readouts()
        for (const lock of locks) lock.apply()
    }

    const change = (edit: Partial<GasKnobs>, settled: boolean): void => {
        options.setGas({ ...gas(), ...edit }, settled)
        if (settled) sync(true)
        else readouts()
    }
    for (const { input, key } of sliders) {
        input.addEventListener('input', () => { change({ [key]: snapGas(key, input.valueAsNumber) }, false) })
        input.addEventListener('change', () => { change({}, true) })
    }
    sides.addEventListener('change', () => { change({ poleSides: Number(sides.value) }, true) })
    reset.addEventListener('click', () => {
        options.applySeeded()
        sync(true)
        preset.focus()
    })
    preset.addEventListener('change', () => {
        if (preset.value === 'seeded') options.applySeeded()
        else options.applyPreset(GAS_PRESETS[preset.value as GasPresetName])
        sync(true)
    })
    colors.addEventListener('change', () => {
        const id = colors.value
        if (id === 'custom') return selects()
        const set = id === 'seeded' ? seededGasColors(options.seed()) : GAS_PALETTES[id as GasPaletteId]
        options.recolor(set.map((color) => Color.fromHex(color)))
        sync(true)
    })

    return {
        sync,
        refresh: () => { if (!sections[0]!.hidden) readouts() },
        locked: (section) => lockOf(section).locked(),
        unlock: () => { for (const lock of locks) lock.set(false) },
    }
}
