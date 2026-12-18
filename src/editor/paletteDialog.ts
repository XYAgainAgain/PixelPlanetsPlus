import { Color } from '../palette'
import { $ } from './controls'

export interface PaletteDialogOptions {
    readonly read: () => readonly Color[]
    readonly apply: (colors: readonly Color[]) => void
}

const parsePalette = (text: string, count: number): Color[] | string => {
    const colors: Color[] = []
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
        const line = raw.trim().replace(/,$/, '').trimEnd()
        if (line === '') continue
        try {
            colors.push(Color.fromHex(line))
        } catch {
            return `Line ${index + 1} is not a #RRGGBB color: ${line}`
        }
    }
    return colors.length === count ? colors : `This palette has ${count} colors, and the text has ${colors.length}.`
}

export const setupPaletteDialog = ({ read, apply }: PaletteDialogOptions): { close: () => void } => {
    const dialog = $<HTMLDialogElement>('palette-dialog')
    const text = $<HTMLTextAreaElement>('palette-text')
    const message = $<HTMLOutputElement>('palette-message')

    $('palette-transfer').addEventListener('click', () => {
        text.value = read().map((color) => color.toHex()).join('\n')
        message.value = ''
        dialog.showModal()
    })
    // A clipboard reply can land after the dialog closed or reopened on another palette.
    let visit = 0
    dialog.addEventListener('close', () => { visit += 1 })
    const wireClipboard = (id: string, act: () => Promise<() => void>, done: string, failed: string): void => {
        $(id).addEventListener('click', async () => {
            const mine = visit
            try {
                const finish = await act()
                if (mine !== visit) return
                finish()
                message.value = done
            } catch (error: unknown) {
                if (mine === visit) message.value = failed
                console.error(error)
            }
        })
    }
    wireClipboard('palette-copy', async () => {
        await navigator.clipboard.writeText(text.value)
        return () => {}
    }, 'Copied palette.', 'Clipboard copy failed.')
    wireClipboard('palette-paste', async () => {
        const pasted = await navigator.clipboard.readText()
        return () => { text.value = pasted }
    }, 'Pasted palette.', 'Clipboard paste failed.')
    $('palette-apply').addEventListener('click', () => {
        const colors = parsePalette(text.value, read().length)
        if (typeof colors === 'string') {
            message.value = colors
            return
        }
        apply(colors)
        message.value = 'Applied palette.'
    })
    return {
        close: () => {
            visit += 1
            dialog.close()
        },
    }
}
