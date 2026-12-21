import type { DitherMode, LightSource, PlanetKnobs, PlanetLook } from '../tsl/settings'
import type { PlanetTypeId } from '../tsl/values'

export type Vec2 = readonly [number, number]
// Links store a zoom's index.
export const EXPORT_SCALES = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96] as const
export type ExportScale = typeof EXPORT_SCALES[number]
export type PlaybackDirection = 'forward' | 'reverse' | 'ping-pong'

export interface ExportEffectV1 {
    id: string
    version: number
    enabled: boolean
    parameters: Readonly<Record<string, boolean | number | string>>
}

export type BackdropBaseV2 =
    | { kind: 'transparent' }
    | { kind: 'solid', color: string }
    | { kind: 'gradient', phase: number }

export interface BackdropStarsV2 {
    seed: number
    density: number
    brightness: number
    starScale: number
    specialStarMix: number
}

export interface BackdropV2 {
    base: BackdropBaseV2
    stars: BackdropStarsV2 | null
}

// Planet-first sizing: the body renders at its canonical frame (layout.ts), enlarged by a whole-number zoom.
export interface SceneRecipeV3 {
    schema: 'pixelplanetsplus-scene@3'
    celestialType: PlanetTypeId
    canvas: { width: number, height: number }
    body: {
        center: Vec2
        phase: number
        // Whole degrees
        rotation: number
        // One default-style light as its position; null on self-lit bodies. Read through lightsOf.
        light: Vec2 | null
        // Any other arrangement; `light` is null
        lights?: readonly LightSource[]
    }
    seed: number
    pixels: number
    palette: readonly (readonly string[])[]
    layers: readonly { id: string, visible: boolean }[]
    dither: boolean
    // Absent when dither is off or default
    ditherMode?: DitherMode
    look?: PlanetLook
    knobs?: PlanetKnobs
    backdrop: BackdropV2
    export: {
        // PNG's zoom, and in a RenderRequest the zoom of its format
        scale: ExportScale
        // Absent while the zoom follows openingZoom
        zoomPicked?: true
        // GIF and Spritesheet's zoom, absent at 1×
        animationScale?: ExportScale
        frameCount: number
        columns: number
        margin: number
        startPhase: number
        endPhase: number
        direction: PlaybackDirection
        // The editor's turn when the scene was framed, so Forward plays that way; absent means clockwise
        counterclockwise?: true
        framesPerSecond: number
    }
    effects: readonly ExportEffectV1[]
}

export type ExportFormat = 'png' | 'gif' | 'spritesheet' | 'png-sequence' | 'scene-package' | 'svg'

export interface RenderRequest {
    id: string
    recipe: SceneRecipeV3
    format: ExportFormat
    includeMetadata: boolean
    includeLayers: boolean
    // Spritesheet only: the frame sequence goes into the same ZIP
    includeSequence?: boolean
}

export type RenderStage = 'preflight' | 'render' | 'palette' | 'encode' | 'package'

export interface RenderProgress {
    requestId: string
    stage: RenderStage
    completed: number
    total: number
}

export interface RenderArtifact {
    filename: string
    mediaType: string
    byteLength: number
}

export interface RenderResult {
    requestId: string
    artifacts: readonly RenderArtifact[]
    warnings: readonly string[]
}

export interface BackdropSummaryV2 {
    base: BackdropBaseV2['kind']
    stars: boolean
}

// Cell i shows phase first + i × step.
export interface PhaseRangeV2 {
    first: number
    step: number
}

// Present only when a post effect changed pixels; red shifts left and blue right by offsetPixels.
export interface PostEffectsSummary {
    chromaticAberration: { offsetPixels: number }
}

export interface SpritesheetMetadataV2 {
    schema: 'pixelplanetsplus-spritesheet@2'
    celestialType: PlanetTypeId
    image: { width: number, height: number }
    frame: { width: number, height: number }
    // Cell i sits at x = margin + (i % columns) × (frame.width + margin), y = margin + ⌊i / columns⌋ × (frame.height + margin).
    grid: { count: number, columns: number, rows: number, margin: number }
    phases: PhaseRangeV2
    // order lists cell indices in playback order; it is omitted when cells already play in order.
    playback: { direction: PlaybackDirection, loop: true, framesPerSecond: number, frameDurationMilliseconds: number, order?: readonly number[] }
    scale: ExportScale
    transparent: boolean
    backdrop: BackdropSummaryV2
    postEffects?: PostEffectsSummary
}

export interface SequenceMetadataV2 {
    schema: 'pixelplanetsplus-sequence@2'
    celestialType: PlanetTypeId
    frame: { width: number, height: number }
    // File i (0-based) is prefix + String(i + 1).padStart(digits, '0') + '.png'.
    files: { count: number, prefix: string, digits: number }
    // Ping-Pong revisits phases, so it lists every file's phase instead of a range.
    phases: PhaseRangeV2 | readonly number[]
    playback: { direction: PlaybackDirection, loop: true, framesPerSecond: number, frameDurationMilliseconds: number }
    scale: ExportScale
    transparent: boolean
    backdrop: BackdropSummaryV2
    postEffects?: PostEffectsSummary
}
