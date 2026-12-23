import { loopsToMove } from '../tsl/ring/spec'
import { PLANETS } from '../tsl/values'
import { ringsOf } from './layout'
import { SCENE_LIMITS } from './recipe'
import type { ExportFormat, PlaybackDirection, SceneRecipeV3 } from './types'

const FULL_CYCLE = 1
const FULL_CYCLE_TOLERANCE = 1e-9
/* GIF delays are whole centiseconds, and browsers play 0 and 1 cs as 10 cs, so 2 cs is the shortest delay that holds. */
export const GIF_MAX_FRAMES_PER_SECOND = 50

export function generatePhaseSamples(
    startPhase: number,
    endPhase: number,
    frameCount: number,
    direction: PlaybackDirection,
): number[] {
    assertFinite('startPhase', startPhase)
    assertFinite('endPhase', endPhase)
    assertPositiveInteger('frameCount', frameCount)

    if (direction === 'ping-pong') {
        return generatePingPongSamples(startPhase, endPhase, frameCount)
    }

    if (frameCount === 1) {
        return [direction === 'reverse' ? endPhase : startPhase]
    }

    const isFullCycle = Math.abs(Math.abs(endPhase - startPhase) - FULL_CYCLE)
        <= FULL_CYCLE_TOLERANCE * Math.max(1, Math.abs(startPhase), Math.abs(endPhase))
    const steps = isFullCycle ? frameCount : frameCount - 1
    const from = direction === 'forward' ? startPhase : endPhase
    const to = direction === 'forward' ? endPhase : startPhase

    return Array.from({ length: frameCount }, (_, index) => from + (to - from) * index / steps)
}

export function loopsSeamlessly(
    startPhase: number,
    endPhase: number,
    direction: PlaybackDirection,
): boolean {
    assertFinite('startPhase', startPhase)
    assertFinite('endPhase', endPhase)

    return direction === 'ping-pong' || Math.abs(Math.abs(endPhase - startPhase) - FULL_CYCLE)
        <= FULL_CYCLE_TOLERANCE * Math.max(1, Math.abs(startPhase), Math.abs(endPhase))
}

export function distributeGifDelays(
    framesPerSecond: number,
    frameCount: number,
): number[] {
    assertFinite('framesPerSecond', framesPerSecond)
    assertPositiveInteger('frameCount', frameCount)
    if (framesPerSecond <= 0) {
        throw new RangeError('framesPerSecond must be greater than zero')
    }

    const totalCentiseconds = Math.round(frameCount * 100 / Math.min(framesPerSecond, GIF_MAX_FRAMES_PER_SECOND))
    return Array.from(
        { length: frameCount },
        (_, index) => Math.round((index + 1) * totalCentiseconds / frameCount)
            - Math.round(index * totalCentiseconds / frameCount),
    )
}

function generatePingPongSamples(startPhase: number, endPhase: number, frameCount: number): number[] {
    if (frameCount < 4 || frameCount % 2 !== 0) {
        throw new RangeError('Ping-Pong requires an even frame count of at least 4.')
    }
    const outboundCount = frameCount / 2 + 1
    const outbound = Array.from(
        { length: outboundCount },
        (_, index) => startPhase + (endPhase - startPhase) * index / (outboundCount - 1),
    )
    return [...outbound, ...outbound.slice(1, -1).reverse()]
}

function assertFinite(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be finite`)
    }
}

function assertPositiveInteger(name: string, value: number): void {
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new RangeError(`${name} must be a positive integer`)
    }
}

type LoopRecipe = Pick<SceneRecipeV3, 'celestialType' | 'knobs' | 'export' | 'pixels'>

// A one-way run of a whole loop has to end where it began. Ping-Pong and partial runs don't.
const closesOneWay = ({ startPhase, endPhase, direction, frameCount }: SceneRecipeV3['export']): boolean =>
    direction !== 'ping-pong' && frameCount > 1 && loopsSeamlessly(startPhase, endPhase, direction)

/* Planet loops that the rings' motion spans, 1 unless a ring turns too slowly to move within one. */
export const ringLoops = (recipe: LoopRecipe): number => {
    const needed = Math.max(1, ...ringsOf(PLANETS[recipe.celestialType], recipe.knobs).filter((ring) => ring.on).map((ring) => loopsToMove(ring, recipe.pixels)))
    return closesOneWay(recipe.export) ? Math.max(1, Math.min(needed, Math.floor(SCENE_LIMITS.frameCount / recipe.export.frameCount))) : needed
}

/* Planet loops the file plays, so a slow ring's motion closes too */
export const playedLoops = (recipe: LoopRecipe): number => closesOneWay(recipe.export) ? ringLoops(recipe) : 1

/* Ping-Pong plays its middle frames twice, so a sheet holds fewer cells than frames. */
export const animatedFrameCounts = (frameCount: number, direction: PlaybackDirection): { frames: number, cells: number } =>
    ({ frames: frameCount, cells: direction === 'ping-pong' ? Math.floor(frameCount / 2) + 1 : frameCount })

/* '' when the timing can play; still formats have no timing. */
export const timingProblem = (
    format: ExportFormat,
    { startPhase, endPhase, frameCount, direction }: { startPhase: number, endPhase: number, frameCount: number, direction: PlaybackDirection },
): string => {
    if (format !== 'gif' && format !== 'spritesheet' && format !== 'png-sequence') return ''
    try {
        generatePhaseSamples(startPhase, endPhase, frameCount, direction)
        return ''
    } catch (error) {
        return error instanceof Error ? error.message : String(error)
    }
}

/* Seconds per unit of phase (from the phase each played frame advances, Ping-Pong on its outbound leg) and per frame; a GIF plays at most at its cap. */
export const animationTiming = (
    { startPhase, endPhase, frameCount, direction, framesPerSecond }:
        { startPhase: number, endPhase: number, frameCount: number, direction: PlaybackDirection, framesPerSecond: number },
    gif = false,
): { loopSeconds: number, frameSeconds: number } => {
    const frameSeconds = 1 / (gif ? Math.min(framesPerSecond, GIF_MAX_FRAMES_PER_SECOND) : framesPerSecond)
    const span = Math.abs(endPhase - startPhase)
    const full = Math.abs(span - FULL_CYCLE) <= FULL_CYCLE_TOLERANCE * Math.max(1, Math.abs(startPhase), Math.abs(endPhase))
    const steps = direction === 'ping-pong' ? frameCount / 2 : full ? frameCount : frameCount - 1
    const advance = steps > 0 ? span / steps : 0
    return { loopSeconds: advance > 0 ? frameSeconds / advance : frameCount * frameSeconds, frameSeconds }
}

/* A GIF recipe at a playable rate, keeping the duration where possible and a frame count the direction accepts. */
export const playableGifTiming = (frameCount: number, framesPerSecond: number, direction: PlaybackDirection): { frameCount: number, framesPerSecond: number } => {
    if (framesPerSecond <= GIF_MAX_FRAMES_PER_SECOND) return { frameCount, framesPerSecond }
    const kept = Math.max(1, Math.round(frameCount * GIF_MAX_FRAMES_PER_SECOND / framesPerSecond))
    return {
        frameCount: direction === 'ping-pong' ? Math.max(4, kept + kept % 2) : kept,
        framesPerSecond: GIF_MAX_FRAMES_PER_SECOND,
    }
}
