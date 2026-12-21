import { TEXTURE_CEILING } from '../gpu'
import type { PlanetKnobs } from '../tsl/settings'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import { bodyFrameCells, stageShare } from './layout'
import { EXPORT_SCALES, type ExportScale } from './types'

interface Size { width: number, height: number }

/* Links store only whether a zoom was picked, so this must stay deterministic. */
export const openingZoom = (type: PlanetTypeId, pixels: number, { width, height }: Size, knobs?: PlanetKnobs): ExportScale => {
    const metadata = PLANETS[type]
    const wanted = stageShare(metadata, width / height, knobs, pixels) * height / pixels
    const most = Math.min(width, height) / bodyFrameCells(metadata, pixels, knobs)
    return EXPORT_SCALES.filter((scale) => scale <= most)
        .reduce<ExportScale>((best, scale) => Math.abs(scale - wanted) < Math.abs(best - wanted) ? scale : best, 1)
}

/* Stage-shaped, grown until the 1× frame fits or a side reaches the texture ceiling. */
export const openingCanvas = (type: PlanetTypeId, pixels: number, view: Size, knobs?: PlanetKnobs): Size => {
    const short = Math.min(view.width, view.height)
    const grow = Math.min(bodyFrameCells(PLANETS[type], pixels, knobs) / short, TEXTURE_CEILING / Math.max(view.width, view.height))
    if (grow <= 1) return view
    const side = (length: number): number => Math.min(TEXTURE_CEILING, Math.ceil(length * grow))
    return { width: side(view.width), height: side(view.height) }
}
