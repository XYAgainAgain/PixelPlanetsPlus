import { groupRings } from '../tsl/group/systems'
import { loopsToMove } from '../tsl/ring/spec'
import { PLANETS } from '../tsl/values'
import { hostBody, ringsOf } from './layout'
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

type LoopRecipe = Pick<SceneRecipeV3, 'celestialType' | 'seed' | 'knobs' | 'export' | 'pixels'>

const closesOneWay = ({ startPhase, endPhase, direction, frameCount }: SceneRecipeV3['export']): boolean =>
    direction !== 'ping-pong' && frameCount > 1 && loopsSeamlessly(startPhase, endPhase, direction)

/* A rising phase turns the planet clockwise, so a counterclockwise recipe runs end to start */
export const phaseFalls = ({ startPhase, endPhase, direction, counterclockwise }: SceneRecipeV3['export']): boolean =>
    (direction === 'reverse') === (counterclockwise ? startPhase > endPhase : endPhase > startPhase)

/* Over 1 only for a ring too slow to move within one body loop */
export const ringLoops = (recipe: LoopRecipe): number => {
    const metadata = PLANETS[recipe.celestialType]
    const rings = ringsOf(metadata, recipe.knobs)
    const group = recipe.knobs?.group
    const body = group ? null : hostBody(metadata, recipe.pixels, recipe.knobs, recipe.seed)
    const needed = Math.max(1, ...body ? rings.filter((ring) => ring.on).map((ring) => loopsToMove(ring, recipe.pixels, body))
        : rings.length ? groupRings(group!, rings, recipe.pixels).map(({ fitted, host }) => fitted?.on ? loopsToMove(fitted, host.pixels, host) : 1) : [])
    return closesOneWay(recipe.export) ? Math.max(1, Math.min(needed, Math.floor(SCENE_LIMITS.frameCount / recipe.export.frameCount))) : needed
}

/* Over 1 only where a one-way run repeats to close a slow ring's motion */
export const playedLoops = (recipe: LoopRecipe): number => closesOneWay(recipe.export) ? ringLoops(recipe) : 1

/* Ping-Pong plays its middle frames twice, so a sheet holds fewer cells than frames. */
export const animatedFrameCounts = (frameCount: number, direction: PlaybackDirection): { frames: number, cells: number } =>
    ({ frames: frameCount, cells: direction === 'ping-pong' ? Math.floor(frameCount / 2) + 1 : frameCount })

/* '' when the timing can play */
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

/* loopSeconds is per unit of phase (Ping-Pong on its outbound leg); a GIF plays at most at its cap. */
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

/* Keeps the duration where the direction accepts the frame count. */
export const playableGifTiming = (frameCount: number, framesPerSecond: number, direction: PlaybackDirection): { frameCount: number, framesPerSecond: number } => {
    if (framesPerSecond <= GIF_MAX_FRAMES_PER_SECOND) return { frameCount, framesPerSecond }
    const kept = Math.max(1, Math.round(frameCount * GIF_MAX_FRAMES_PER_SECOND / framesPerSecond))
    return {
        frameCount: direction === 'ping-pong' ? Math.max(4, kept + kept % 2) : kept,
        framesPerSecond: GIF_MAX_FRAMES_PER_SECOND,
    }
}
