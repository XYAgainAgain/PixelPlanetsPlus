import { Color } from '../palette'
import { SLOTS as PULSAR_SLOTS } from '../tsl/pulsar/spec'
import type { PlanetRuntime } from '../tsl/registry'
import { SLOTS as STAR_SLOTS } from '../tsl/star/spec'
import type { ColorPicker } from '../ui/colorPicker'
import { part } from '../ui/dom'
import { paintStrip, paintSwatch } from '../ui/swatch'
import { $, type OnEdit } from './controls'

export interface LayerListOptions {
    readonly picker: ColorPicker
    readonly planet: () => PlanetRuntime
    readonly onEdit: OnEdit
    readonly onVisibilityChange: () => void
    readonly colorsLocked: () => boolean
    readonly atmosphereShown: () => boolean
    readonly setAshVisible: (visible: boolean) => void
}

export interface LayerList {
    rebuild: () => void
    showColors: () => void
}

// GasLayers → Gas Layers, Cloud2 → Cloud 2
const layerName = (node: string): string => node.replace(/(?<=[a-z])(?=[A-Z0-9])/g, ' ')

export const createLayerList = ({
    picker, planet, onEdit, onVisibilityChange, colorsLocked, atmosphereShown, setAshVisible,
}: LayerListOptions): LayerList => {
    const list = $('layer-options')
    const template = $<HTMLTemplateElement>('layer-row')
    const shown = $('layers-shown')
    let swatches: { readonly button: HTMLButtonElement, readonly name: string }[] = []
    let ashSwatches: HTMLElement[] = []

    const activeColors = (): string[] => {
        const all = planet().palette.colors().map((color) => color.toHex())
        return atmosphereShown() ? all : all.slice(0, swatches.length)
    }

    const showColors = (): void => {
        const colors = activeColors()
        paintStrip($('palette-strip'), colors)
        $('palette-count').textContent = `${colors.length} Colors`
        const locked = colorsLocked()
        swatches.forEach(({ button, name }, index) => {
            paintSwatch(button, name, colors[index] ?? '#000000')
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

    const createSwatch = (name: string, index: number): HTMLButtonElement => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'ui-swatch'
        button.ariaHasPopup = 'dialog'
        button.ariaExpanded = 'false'
        button.addEventListener('click', () => {
            const { palette } = planet()
            const colors = activeColors()
            picker.open(button, {
                title: name,
                color: colors[index] ?? '#000000',
                reset: palette.defaults()[index]?.toHex() ?? null,
                quickPicks: colors,
                onChange: (hex) => {
                    const next = palette.colors()
                    next[index] = Color.fromHex(hex)
                    palette.setColors(next)
                    showColors()
                    onEdit(false)
                },
                onCommit: () => { onEdit(true) },
            })
        })
        swatches.push({ button, name })
        return button
    }

    const showCount = (): void => {
        const { group, metadata, ashLayer } = planet()
        const menu = metadata.layerMenu ?? metadata.layers.flatMap(({ follows }, index) => follows === undefined ? [index] : [])
        const ash = ashLayer()
        const total = menu.length + Number(ash !== null)
        const visible = menu.filter((index) => group.children[index]?.visible ?? true).length + Number(ash?.visible ?? false)
        shown.hidden = total === 0
        shown.textContent = `${visible}/${total} On`
    }

    const createRow = (name: string, slots: number, layer: number | 'ash' | null, labels: readonly string[] = []): HTMLElement => {
        const row = (template.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement
        const eye = part(row, 'eye', HTMLButtonElement)
        const group = part(row, 'swatches', HTMLElement)
        part(row, 'name', HTMLElement).textContent = name
        group.ariaLabel = `${name} colors`
        group.append(...Array.from({ length: slots }, (_, index) => createSwatch(labels[index] ?? `${name} color ${index + 1}`, swatches.length)))
        if (layer === null) {
            eye.remove()
            return row
        }
        eye.ariaLabel = `${name} layer`
        eye.ariaPressed = String((layer === 'ash' ? planet().ashLayer()?.visible : planet().group.children[layer]?.visible) ?? true)
        if (layer === 'ash') {
            ashSwatches = ['Ash', 'Smoke', 'Ember'].map((label) => {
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
        const { metadata, palette } = planet()
        // Palette order: each layer's colors, then its dark colors.
        const rows = metadata.layers.flatMap(({ node, colors, darkColors, follows }, index) => follows !== undefined ? [] : createRow(
            layerName(node), colors.length + (darkColors?.length ?? 0), metadata.layerMenu?.includes(index) === false ? null : index,
            node === 'Pulsar' ? PULSAR_SLOTS : planet().star ? STAR_SLOTS.slice(swatches.length) : []))
        const extra = palette.colors().length - swatches.length
        if (planet().ashLayer()) rows.push(createRow('Ash & Smoke', 0, 'ash'))
        if (extra > 0 && atmosphereShown()) rows.push(createRow('Atmosphere', extra, null))
        list.replaceChildren(...rows)
        showCount()
        showColors()
    }

    return { rebuild, showColors }
}
