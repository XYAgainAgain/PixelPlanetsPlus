import { Color } from '../palette'
import type { PaletteController } from '../paletteSystem'
import { LOOKS, LOOK_NAMES, type LookId } from '../shared/blackHole/kinds.js'
import { holeCode } from '../tsl/blackHole/code'
import type { HoleCard, HoleKnobs, HolePreset } from '../tsl/blackHole/choice'
import type { PlanetKnobs } from '../tsl/settings'
import { setAvailable } from '../ui/hint'
import { setupSections } from '../ui/sections'
import { setupSelects } from '../ui/select'
import { setupSliders } from '../ui/slider'
import { $, amount, fieldMarkup, moveSlider, percent, showReadout } from './controls'
import { createDresser } from './dresser'
import { createSectionLock, type SectionLock } from './sectionLock'

export interface HoleCardsOptions {
    readonly seed: () => number
    readonly knobs: () => PlanetKnobs
    readonly palette: () => PaletteController
    readonly set: (hole: HoleKnobs, settled: boolean, colors?: readonly string[]) => void
    readonly apply: (preset: HolePreset) => void
    readonly reset: () => void
    readonly onLock: () => void
}
export interface HoleCards {
    readonly sync: (shown: boolean) => void
    readonly refresh: () => void
    readonly locked: (card: HoleCard) => boolean
    readonly unlock: () => void
}

type Numbers = { [K in keyof HoleKnobs]: HoleKnobs[K] extends number ? K : never }[keyof HoleKnobs]
const PLAIN: readonly (readonly [card: HoleCard, key: Exclude<Numbers, 'width'>, label: string, wears: string, read: (value: number) => string])[] = [
    ['hole', 'size', 'Size', 'size', (v) => `${v.toFixed(2)}×`],
    ['hole', 'ring', 'Photon Ring', 'ring', amount],
    ['disk', 'inner', 'Inner Edge', 'inner', (v) => `${v.toFixed(1)}×`],
    ['disk', 'brightness', 'Brightness', 'brightness', percent],
    ['disk', 'glow', 'Glow', 'glow', amount],
    ['disk', 'beaming', 'Beaming', 'beaming', amount],
    ['disk', 'tint', 'Color Shift', 'shift', amount],
    ['disk', 'arms', 'Arms', 'arms', String],
    ['jets', 'jets', 'Jet Length', 'jets', (v) => `${v}×`],
    ['jets', 'jetWidth', 'Jet Width', 'jetWidth', percent],
    ['jets', 'knots', 'Knots', 'knots', amount],
    ['jets', 'jetFlow', 'Jet Speed', 'jetSpeed', (v) => `${v * 2}×`],
]
const CARDS = [['hole', 'Black Hole', 'sec-gas'], ['disk', 'Disk', 'sec-terrain'], ['jets', 'Jets', 'sec-terrain']] as const

const cardMarkup = (card: HoleCard, title: string): string => `<details id="sec-${card}" class="ui-section ui-frame" open hidden><summary><h2>${title}</h2>
    <button type="button" class="ui-btn ui-btn--sm ui-btn--icon ui-btn--lock" data-part="lock" data-tip="lockCard" aria-label="Lock ${title}" aria-pressed="false">
    <svg class="ui-icon when-on" aria-hidden="true"><use href="#icon-locked"></use></svg><svg class="ui-icon when-off" aria-hidden="true"><use href="#icon-unlocked"></use></svg></button></summary>
    <div class="ui-body"><p id="sec-${card}-locked" class="ui-hint" data-part="locked" hidden>Locked: rerolls and edits paused</p><div id="${card}-fields" class="space-y-3"></div></div></details>`
const sliderMarkup = (id: string, label: string, wears: string, [low, high, step]: readonly [number, number, number]): string => fieldMarkup(id, label,
    `<div class="ui-slider" data-star="${wears}"${(high - low) / step <= 12 ? ' data-notches' : ''}><input id="${id}" type="range" min="${low}" max="${high}" step="${step}" autocomplete="off"></div>`)
    .replace('<span class="ui-row-end"></span>', `<output id="${id}-value" class="ui-readout" for="${id}"></output>`)
const selectMarkup = (id: string, label: string, options: string): string => fieldMarkup(id, label, `<select id="${id}" class="ui-select" autocomplete="off">${options}</select>`)
const switchMarkup = (id: string, label: string): string => `<div><div class="ui-option"><label class="ui-label" for="${id}">${label}</label>
    <button type="button" class="ui-tip" data-tip="${id}" aria-label="About ${label}">?</button>
    <input id="${id}" class="ui-switch" type="checkbox" role="switch" autocomplete="off"></div><p id="${id}-hint" class="ui-hint" hidden></p></div>`
const option = (value: string, text: string, hidden = false): string => `<option value="${value}"${hidden ? ' hidden' : ''}>${text}</option>`

export const createHoleCards = ({ seed, knobs, palette, set, apply, reset, onLock }: HoleCardsOptions): HoleCards => {
    const { HOLE_PALETTES, HOLE_PRESETS, HOLE_RANGES, KELVIN, OUTER_RANGE, fit, holeKnob, holeOf, isTrueGas, outerOf, presetWorn, seededHole, trueColors, trueGas, trueRing, widthFor, withLook } = holeCode()
    const hole = (): HoleKnobs => holeOf(seed(), knobs())
    const colors = (): string[] => palette().colors().map((color) => color.toHex())
    // Temperature moves by an even ratio
    const [coldest, hotness] = [KELVIN[0], KELVIN[1] / KELVIN[0]]

    for (const [card, title, before] of CARDS) {
        const made = document.createElement('template')
        made.innerHTML = cardMarkup(card, title)
        setupSections(made.content)
        $(before).before(made.content)
    }
    const fill = (card: HoleCard, ...fields: readonly string[]): void => { $(`${card}-fields`).innerHTML = fields.join('') }
    const plain = (...keys: readonly Numbers[]): string => PLAIN.filter(([, key]) => keys.includes(key)).map(([, key, label, wears]) => sliderMarkup(`hole-${key}`, label, wears, HOLE_RANGES[key])).join('')
    fill('hole',
        selectMarkup('hole-preset', 'Preset', option('seeded', 'Seeded') + option('custom', 'Custom', true) + HOLE_PRESETS.map(({ id, name }) => option(id, name)).join('')),
        selectMarkup('hole-colors', 'Colors', option('seeded', 'Seeded') + option('true', 'True Color') + option('custom', 'Custom', true)
            + [...new Set(HOLE_PALETTES.map(({ kind }) => kind))].map((kind) => `<optgroup label="${kind}">${HOLE_PALETTES.filter((each) => each.kind === kind).map(({ id, name }) => option(id, name)).join('')}</optgroup>`).join('')),
        sliderMarkup('hole-kelvin', 'Temperature', 'temperature', [0, 100, 1]), plain('size', 'ring'))
    fill('disk',
        selectMarkup('hole-look', 'Disk', option('', 'None') + LOOKS.map((look) => option(look, LOOK_NAMES[look])).join('')),
        sliderMarkup('hole-width', 'Disk Width', 'width', HOLE_RANGES.width), plain('inner', 'brightness', 'glow', 'beaming', 'tint', 'arms'), switchMarkup('hole-bend', 'Bend Light'))
    fill('jets', switchMarkup('hole-jets-on', 'Jets'), `<div id="hole-jet-fields" class="space-y-3">${plain('jets', 'jetWidth', 'knots', 'jetFlow')}</div>`)
    const sections = CARDS.map(([card]) => $(`sec-${card}`))
    for (const section of sections) {
        setupSliders(section)
        setupSelects(section)
    }
    const [preset, paint, look] = ['hole-preset', 'hole-colors', 'hole-look'].map((id) => $<HTMLSelectElement>(id)) as [HTMLSelectElement, HTMLSelectElement, HTMLSelectElement]
    const [bend, jetsOn] = ['hole-bend', 'hole-jets-on'].map((id) => $<HTMLInputElement>(id)) as [HTMLInputElement, HTMLInputElement]
    const [width, kelvin] = ['hole-width', 'hole-kelvin'].map((id) => $<HTMLInputElement>(id)) as [HTMLInputElement, HTMLInputElement]
    const sliders = PLAIN.map(([, key, , , read]) => ({ input: $<HTMLInputElement>(`hole-${key}`), key, read }))
    const locks = Object.fromEntries(CARDS.map(([card]) => [card, createSectionLock($(`sec-${card}`), () => {
        sync(true)
        onLock()
    })])) as Record<HoleCard, SectionLock>
    // The disk from cold to hot, the ring of light, and the jets from dark to light
    const dresser = createDresser('black hole', () => import('../ui/holeKnobs'), () => {
        const all = palette().colors()
        return [0, 1, 2, 3, 4, 5, 8, 10, 11, 12].map((slot) => all[slot]!)
    })

    const change = (edit: Partial<HoleKnobs>, settled: boolean, painted?: readonly string[]): void => {
        set({ ...hole(), ...edit }, settled, painted)
        if (settled) sync(true)
        else readouts()
    }
    const onSlider = (input: HTMLInputElement, edit: () => void): void => {
        input.addEventListener('input', edit)
        for (const type of ['change', 'pointerup']) input.addEventListener(type, () => { change({}, true) })
    }
    for (const { input, key } of sliders) onSlider(input, () => { change({ [key]: fit(key, input.valueAsNumber) }, false) })
    const shownWidth = (of: HoleKnobs): number => widthFor(of.kind, outerOf(of))
    onSlider(width, () => { change({ width: shownWidth({ ...hole(), width: fit('width', width.valueAsNumber) }) }, false) })
    onSlider(kelvin, () => {
        const [next, held] = [Math.round(coldest * hotness ** (kelvin.valueAsNumber / 100) / 10) * 10, colors()]
        // A ring of light with a hand-picked color keeps it
        change({ kelvin: next }, false, [...trueGas(next), held[6]!, held[7]!, held[8] === trueRing(hole().kelvin!) ? trueRing(next) : held[8]!, ...held.slice(9)])
    })
    preset.addEventListener('change', () => {
        if (preset.value === 'custom') return readouts()
        const picked = HOLE_PRESETS.find(({ id }) => id === preset.value)
        if (picked) apply(picked)
        else reset()
    })
    paint.addEventListener('change', () => {
        if (paint.value === 'custom') return readouts()
        if (paint.value === 'true') {
            const { kelvin: hottest, colors: glowing } = trueColors(hole().kind)
            change({ kelvin: hottest }, true, glowing)
        } else change({ kelvin: null }, true, HOLE_PALETTES.find(({ id }) => id === paint.value)?.colors ?? seededHole(seed()).colors)
    })
    // Every switch starts from the disk whose Brightness came by hand, so a way through others ends where it began
    let [home, left] = [hole(), hole()]
    look.addEventListener('change', () => {
        const now = hole()
        if (now.kind !== left.kind || now.look !== left.look || now.brightness !== left.brightness) home = now
        left = { ...now, ...withLook(home, (look.value || null) as LookId | null) }
        change(left, true)
    })
    // NaN equals nothing, so even the old value counts when a hand sets it
    $('hole-brightness').addEventListener('input', () => { left = { ...left, brightness: NaN } })
    bend.addEventListener('change', () => { change({ bend: bend.checked }, true) })
    jetsOn.addEventListener('change', () => { change({ jetsOn: jetsOn.checked }, true) })

    const available = (id: string, on: boolean, why: string): void => {
        $(`${id}-hint`).textContent = why
        setAvailable($<HTMLInputElement>(id), $(`${id}-hint`), on)
    }
    // Leaves the thumbs alone, so a drag doesn't jump to its snapped value
    const readouts = (): void => {
        const [now, held] = [hole(), colors()]
        for (const { input, key, read } of sliders) showReadout(input, read(now[key]))
        showReadout(width, `${outerOf(now).toFixed(1)}×`)
        showReadout(kelvin, now.kelvin ? `${now.kelvin.toLocaleString('en-US')} K` : '–')
        const wears = (set: readonly string[]): boolean => set.every((hex, slot) => Color.fromHex(hex).toHex() === held[slot])
        const standing = seededHole(seed())
        const seeded = wears(standing.colors)
        paint.value = now.kelvin ? 'true' : seeded ? 'seeded' : HOLE_PALETTES.find((each) => wears(each.colors))?.id ?? 'custom'
        const worn = presetWorn(now)
        preset.value = seeded && !holeKnob(seed(), { ...now, back: standing.hole.back }) ? 'seeded' : worn && wears(worn.colors) ? worn.id : 'custom'
        dresser.refresh()
    }
    const sync = (shown: boolean): void => {
        for (const section of sections) section.hidden = !shown
        dresser.show(shown)
        if (!shown) return
        const now = hole()
        for (const { input, key } of sliders) moveSlider(input, now[key])
        // The slider's ends are outer edges, the same for every kind
        ;[width.min, width.max] = OUTER_RANGE.map((edge) => String(widthFor(now.kind, edge))) as [string, string]
        moveSlider(width, shownWidth(now))
        moveSlider(kelvin, Math.round(100 * Math.log((now.kelvin ?? coldest) / coldest) / Math.log(hotness)))
        look.value = now.look ?? ''
        bend.checked = now.bend
        jetsOn.checked = now.jetsOn
        $('hole-jet-fields').hidden = !now.jetsOn
        kelvin.closest<HTMLElement>('.ui-field')!.hidden = now.kelvin === null
        for (const id of ['width', 'inner', 'brightness', 'glow', 'tint']) available(`hole-${id}`, now.look !== null, 'Needs a disk')
        available('hole-bend', now.look !== null || !!knobs().rings?.some(({ on }) => on), 'Needs a disk or a ring')
        available('hole-beaming', now.look !== null || now.jetsOn, 'Needs a disk or jets')
        available('hole-arms', now.look === 'spiral', 'For the Spiral disk')
        readouts()
        for (const lock of Object.values(locks)) lock.apply()
    }
    return {
        sync,
        refresh: () => {
            if (sections[0]!.hidden) return
            const now = hole()
            if (now.kelvin && !isTrueGas(now.kelvin, colors())) {
                set({ ...now, kelvin: null }, false)
                sync(true)
            } else readouts()
        },
        locked: (card) => locks[card].locked(),
        unlock: () => { for (const lock of Object.values(locks)) lock.set(false) },
    }
}
