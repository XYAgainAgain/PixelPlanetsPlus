import { Color } from '../palette'
import { SLOTS } from '../tsl/pulsar/spec'
import type { PlanetRuntime } from '../tsl/registry'
import type { ColorPicker } from '../ui/colorPicker'
import { part } from '../ui/dom'
import { paintStrip, paintSwatch } from '../ui/swatch'
import { $, type OnEdit } from './controls'

export interface LayerListOptions {
    readonly picker: ColorPicker
    readonly planet: () => PlanetRuntime
    readonly onEdit: OnEdit
    readonly onVisibilityChange: () => void
    /* Whether a locked card holds the colors */
    readonly colorsLocked: () => boolean
    readonly atmosphereShown: () => boolean
}

export interface LayerList {
    rebuild: () => void
    showColors: () => void
}

// GasLayers → Gas Layers, Cloud2 → Cloud 2
const layerName = (node: string): string => node.replace(/(?<=[a-z])(?=[A-Z0-9])/g, ' ')

export const createLayerList = ({
    picker, planet, onEdit, onVisibilityChange, colorsLocked, atmosphereShown,
}: LayerListOptions): LayerList => {
    const list = $('layer-options')
    const template = $<HTMLTemplateElement>('layer-row')
    const shown = $('layers-shown')
    let swatches: { readonly button: HTMLButtonElement, readonly name: string }[] = []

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
        const { group, metadata } = planet()
        const menu = metadata.layerMenu ?? metadata.layers.map((_, index) => index)
        shown.hidden = menu.length === 0
        shown.textContent = `${menu.filter((index) => group.children[index]?.visible ?? true).length}/${menu.length} On`
    }

    const createRow = (name: string, slots: number, layer: number | null, labels: readonly string[] = []): HTMLElement => {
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
        eye.ariaPressed = String(planet().group.children[layer]?.visible ?? true)
        eye.addEventListener('click', () => {
            const visible = eye.ariaPressed !== 'true'
            eye.ariaPressed = String(visible)
            planet().setLayerVisible(layer, visible)
            showCount()
            onVisibilityChange()
            onEdit(true)
        })
        return row
    }

    const rebuild = (): void => {
        picker.close()
        swatches = []
        const { metadata, palette } = planet()
        // Palette order: each layer's colors, then its dark colors.
        const rows = metadata.layers.map(({ node, colors, darkColors }, index) => createRow(
            layerName(node), colors.length + (darkColors?.length ?? 0), metadata.layerMenu?.includes(index) === false ? null : index,
            node === 'Pulsar' ? SLOTS : []))
        const extra = palette.colors().length - swatches.length
        if (extra > 0 && atmosphereShown()) rows.push(createRow('Atmosphere', extra, null))
        list.replaceChildren(...rows)
        showCount()
        showColors()
    }

    return { rebuild, showColors }
}
