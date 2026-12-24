import type { BuddyPlace } from '../tsl/star/buddy'
import type { StageScale } from './stageZoom'

// CSS px
const MARGIN = 4

type Size = Pick<HTMLElement, 'clientWidth' | 'clientHeight'>
/* CSS px; `scale` is CSS px per planet width */
const boxOn = (place: BuddyPlace, scale: StageScale, pixels: number, { clientWidth, clientHeight }: Size) => {
    const [left, top] = [clientWidth / 2 + place.x / pixels * scale.x, clientHeight / 2 + place.y / pixels * scale.y]
    return { left, top, right: left + place.width / pixels * scale.x, bottom: top + place.height / pixels * scale.y }
}
export const isCropped = (place: BuddyPlace, scale: StageScale, pixels: number, stage: Size): boolean => {
    const { left, top, right, bottom } = boxOn(place, scale, pixels, stage)
    return left < 0 || top < 0 || right > stage.clientWidth || bottom > stage.clientHeight
}

export const createBuddyLabel = (label: HTMLElement, stage: HTMLElement) => {
    let drawn = ''
    return (place: BuddyPlace | null, scale: StageScale, pixels: number): void => {
        const { clientWidth: wide, clientHeight: tall } = stage
        const key = place ? [place.id, place.x, place.y, place.width, place.height, pixels, scale.x, scale.y, wide, tall].join() : ''
        if (key === drawn) return
        drawn = key
        label.hidden = !place
        if (!place) return
        const { left, top, right, bottom } = boxOn(place, scale, pixels, stage)
        const around = place.x < 0
        label.hidden = left > wide || right < 0 || top > tall || bottom < 0
        if (label.hidden) return
        label.textContent = place.label.text
        const { offsetWidth, offsetHeight } = label
        // Rounded, so the pixel font stays sharp
        const at = Math.round(around ? (left + right - offsetWidth) / 2 : Math.min((left + right - offsetWidth) / 2, wide - offsetWidth - MARGIN))
        label.style.translate = `${Math.max(MARGIN, at)}px ${Math.round(Math.min(bottom + MARGIN, tall - offsetHeight - MARGIN))}px`
    }
}
