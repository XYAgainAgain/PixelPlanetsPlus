import { STAGE_HEIGHT } from './export/layout'

const COVERAGE_SLACK = 1.15

export interface LiveWindow {
    readonly frameCells: number
    readonly windowCells: number
    readonly side: number
    readonly screenResolution?: true
}

export const liveTargetSide = (windowCells: number, cap: number): number =>
    Math.max(1, Math.min(cap, windowCells))

export const visibleCellsAtUnitZoom = (pixels: number, baseScale: number, aspect: number): number =>
    STAGE_HEIGHT * Math.max(1, aspect) * pixels / baseScale

export const chooseLiveWindow = (
    frameCells: number, visible: number, cap: number, resting: boolean, cached?: LiveWindow,
): LiveWindow => {
    const aligned = (cells: number): number => Math.min(frameCells, frameCells - 2 * Math.floor((frameCells - cells) / 2))
    const required = aligned(Math.max(1, visible))
    // Widen the motion margin gradually above the 1:1 boundary.
    const slack = required * (COVERAGE_SLACK - 1)
    const motionMargin = required <= cap ? slack : Math.min(slack, required - cap)
    const padded = aligned(required + (resting ? 2 : Math.max(2, motionMargin)))
    const limit = required <= cap ? frameCells - 2 * Math.ceil((frameCells - cap) / 2) : frameCells
    const windowCells = Math.min(padded, limit)
    if (cached?.frameCells === frameCells && cached.windowCells >= required) {
        const atArtResolution = cached.side === cached.windowCells
        const significantGain = cached.windowCells >= windowCells * COVERAGE_SLACK
        if (atArtResolution || windowCells >= cached.windowCells || (required > cap && !resting && !significantGain)) return cached
    }
    return { frameCells, windowCells, side: liveTargetSide(windowCells, cap) }
}

export const chooseScreenWindow = (
    art: LiveWindow, devicePxPerCell: number, screenCap: number, wasScreenResolution: boolean,
): LiveWindow => {
    // The 1:1 zoom snap can land a float64 ULP under 1, and that counts as art resolution.
    if (devicePxPerCell >= 1 - 1e-6 || screenCap < 1) return art
    const span = art.windowCells * devicePxPerCell
    // Only extend the screen-resolution regime into the overlap, where mips can already average.
    const threshold = wasScreenResolution ? 0.48 : 0.5
    if (span <= art.side * threshold) return art
    const side = Math.min(screenCap, Math.ceil(art.frameCells * devicePxPerCell))
    return { frameCells: art.frameCells, windowCells: side / devicePxPerCell, side, screenResolution: true }
}

export const coveredZoom = (window: LiveWindow, visibleAtUnitZoom: number, zoom: number): number =>
    window.windowCells >= window.frameCells ? zoom : Math.max(zoom, visibleAtUnitZoom / window.windowCells)
