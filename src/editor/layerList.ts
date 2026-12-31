import { Color } from '../palette'
import { SLOTS as PULSAR_SLOTS } from '../tsl/pulsar/spec'
import type { PaletteController } from '../paletteSystem'
import type { PlanetRuntime } from '../tsl/registry'
import type { PlanetValues } from '../tsl/values'
import type { ColorPicker } from '../ui/colorPicker'
import { part } from '../ui/dom'
import { paintStrip, paintSwatch } from '../ui/swatch'
import { $, type OnEdit } from './controls'

export interface LayerListOptions {
    readonly picker: ColorPicker
    readonly planet: () => PlanetRuntime
    // Of the star that the cards edit, in a group
    readonly palette: () => PaletteController
    readonly metadata: () => PlanetValues
    readonly onEdit: OnEdit
    readonly onVisibilityChange: () => void
    readonly colorsLocked: () => boolean
    readonly atmosphereShown: () => boolean
    readonly setAshVisible: (visible: boolean) => void
    // A group's stars have no switches
    readonly eyes: () => boolean
    readonly starSlots: () => { readonly names: readonly string[], readonly unused: readonly number[] } | null
}

export interface LayerList {
    rebuild: () => void
    showColors: () => void
}

// GasLayers → Gas Layers, Cloud2 → Cloud 2
const layerName = (node: string): string => node.replace(/(?<=[a-z])(?=[A-Z0-9])/g, ' ')

export const createLayerList = ({
    picker, planet, palette: paletteOf, metadata: metadataOf, onEdit, onVisibilityChange, colorsLocked, atmosphereShown, setAshVisible, eyes, starSlots,
}: LayerListOptions): LayerList => {
    const list = $('layer-options')
    const template = $<HTMLTemplateElement>('layer-row')
    const shown = $('layers-shown')
    let swatches: { readonly button: HTMLButtonElement, readonly name: string, readonly slot: number }[] = []
    // Unused slots at the last rebuild
    let left = ''
    let ashSwatches: HTMLElement[] = []

    const activeColors = (): string[] => {
        const all = paletteOf().colors().map((color) => color.toHex())
        return atmosphereShown() ? all : swatches.map(({ slot }) => all[slot]!)
    }

    const showColors = (): void => {
        if (String(starSlots()?.unused) !== left) return rebuild()
        const colors = activeColors()
        paintStrip($('palette-strip'), colors)
        $('palette-count').textContent = `${colors.length} Colors`
        const locked = colorsLocked()
        const all = paletteOf().colors()
        swatches.forEach(({ button, name, slot }) => {
            paintSwatch(button, name, all[slot]?.toHex() ?? '#000000')
            button.disabled = locked
        })
        const ash = planet().ashLayer()
        ashSwatches.forEach((swatch, index) => {
            const hex = ash?.colors[index]
            if (!hex) return
            swatch.style.setProperty('--swatch', hex)
            swatch.title = hex
        })
    }

    const createSwatch = (name: string, slot: number): HTMLButtonElement => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'ui-swatch'
        button.ariaHasPopup = 'dialog'
        button.ariaExpanded = 'false'
        button.addEventListener('click', () => {
            const palette = paletteOf()
            picker.open(button, {
                title: name,
                color: palette.colors()[slot]?.toHex() ?? '#000000',
                reset: palette.defaults()[slot]?.toHex() ?? null,
                quickPicks: activeColors(),
                onChange: (hex) => {
                    const next = palette.colors()
                    next[slot] = Color.fromHex(hex)
                    palette.setColors(next)
                    showColors()
                    onEdit(false)
                },
                onCommit: () => { onEdit(true) },
            })
        })
        swatches.push({ button, name, slot })
        return button
    }

    const rowSlots = (): { readonly index: number, readonly slots: readonly number[] }[] => {
        const unused = starSlots()?.unused ?? []
        let next = 0
        return metadataOf().layers.flatMap(({ colors, darkColors, slots, follows }, index) => {
            const every = slots ?? Array.from({ length: colors.length + (darkColors?.length ?? 0) }, () => next++)
            const kept = every.filter((slot) => !unused.includes(slot))
            return follows !== undefined || (every.length > 0 && kept.length === 0) ? [] : [{ index, slots: kept }]
        })
    }

    const showCount = (): void => {
        const { group, ashLayer } = planet()
        const metadata = metadataOf()
        const menu = metadata.layerMenu ?? rowSlots().map(({ index }) => index)
        const ash = ashLayer()
        const total = menu.length + Number(ash !== null)
        const visible = menu.filter((index) => group.children[index]?.visible ?? true).length + Number(ash?.visible ?? false)
        shown.hidden = total === 0 || !eyes()
        shown.textContent = `${visible}/${total} On`
    }

    const createRow = (name: string, slots: readonly number[], layer: number | 'ash' | null, labels: readonly string[] = []): HTMLElement => {
        const row = (template.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement
        const eye = part(row, 'eye', HTMLButtonElement)
        const group = part(row, 'swatches', HTMLElement)
        part(row, 'name', HTMLElement).textContent = name
        group.ariaLabel = `${name} colors`
        group.append(...slots.map((slot, index) => createSwatch(labels[slot] ?? `${name} color ${index + 1}`, slot)))
        if (layer === null) {
            eye.remove()
            return row
        }
        eye.ariaLabel = `${name} layer`
        eye.ariaPressed = String((layer === 'ash' ? planet().ashLayer()?.visible : planet().group.children[layer]?.visible) ?? true)
        if (layer === 'ash') {
            ashSwatches = (name === 'Spore Clouds' ? ['Spores', 'Shaded Spores', 'Sparks'] : ['Ash', 'Smoke', 'Ember']).map((label) => {
                const swatch = document.createElement('span')
                swatch.className = 'ui-swatch'
                swatch.setAttribute('role', 'img')
                swatch.ariaLabel = label
                return swatch
            })
            group.append(...ashSwatches)
        }
        eye.addEventListener('click', () => {
            const visible = eye.ariaPressed !== 'true'
            eye.ariaPressed = String(visible)
            if (layer === 'ash') setAshVisible(visible)
            else planet().setLayerVisible(layer, visible)
            showCount()
            onVisibilityChange()
            onEdit(true)
        })
        return row
    }

    const rebuild = (): void => {
        picker.close()
        swatches = []
        ashSwatches = []
        const [metadata, palette] = [metadataOf(), paletteOf()]
        const star = starSlots()
        left = String(star?.unused)
        const rows = rowSlots().map(({ index, slots }) => {
            const { node } = metadata.layers[index]!
            return createRow(layerName(node), slots, metadata.layerMenu?.includes(index) === false || !eyes() ? null : index, metadata.slotNames ?? (node === 'Pulsar' ? PULSAR_SLOTS : star?.names))
        })
        const extra = palette.colors().map((_, slot) => slot).slice(swatches.length)
        const ash = planet().ashLayer()
        if (ash) rows.push(createRow(ash.name, [], 'ash'))
        if (extra.length > 0 && atmosphereShown()) rows.push(createRow('Atmosphere', extra, null))
        list.replaceChildren(...rows)
        showCount()
        showColors()
    }

    return { rebuild, showColors }
}
