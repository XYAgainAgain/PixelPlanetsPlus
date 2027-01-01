import { TEXTURE_CEILING } from '../gpu'
import { isStarType, type PlanetKnobs } from '../tsl/settings'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import { bodyFrameCells, stageShare } from './layout'
import { EXPORT_SCALES, type ExportScale, type SceneRecipeV3 } from './types'

interface Size { width: number, height: number }

/* Links store only whether a zoom was picked, so this must stay deterministic. */
export const openingZoom = (type: PlanetTypeId, pixels: number, { width, height }: Size, knobs: PlanetKnobs | undefined, seed: number): ExportScale => {
    const metadata = PLANETS[type]
    const wanted = stageShare(metadata, width / height, knobs, pixels, seed) * height / pixels
    const most = Math.min(width, height) / bodyFrameCells(metadata, pixels, knobs, seed)
    return EXPORT_SCALES.filter((scale) => scale <= most)
        .reduce<ExportScale>((best, scale) => Math.abs(scale - wanted) < Math.abs(best - wanted) ? scale : best, 1)
}

export const openingCanvas = (type: PlanetTypeId, pixels: number, view: Size, knobs: PlanetKnobs | undefined, seed: number): Size => {
    const short = Math.min(view.width, view.height)
    const grow = Math.min(bodyFrameCells(PLANETS[type], pixels, knobs, seed) / short, TEXTURE_CEILING / Math.max(view.width, view.height))
    if (grow <= 1) return view
    const side = (length: number): number => Math.min(TEXTURE_CEILING, Math.ceil(length * grow))
    return { width: side(view.width), height: side(view.height) }
}

// s; a shorter loop makes a star's eruptions race
export const CALM_STAR_LOOP = 20
/* At the default 12 fps; a long sheet needs more columns to fit the texture limit */
export const openingFrames = (type: PlanetTypeId): Pick<SceneRecipeV3['export'], 'frameCount' | 'columns'> =>
    isStarType(type) || type === 'blackHole' ? { frameCount: CALM_STAR_LOOP * 12, columns: 16 } : { frameCount: 60, columns: 8 }
