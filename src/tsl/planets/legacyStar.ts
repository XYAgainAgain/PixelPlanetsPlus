import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { createDitherMode } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerRate, seedUniform, SPHERE_CENTER_SLOPE, turned } from '../common'
import { createStarBlobsLayer, createStarBlobsUniforms } from '../layers/starBlobs'
import { NARROWEST_STORM, WIDEST_STORM, createStarFlaresLayer, createStarFlaresUniforms } from '../layers/starFlares'
import { createStarSurfaceLayer, createStarSurfaceUniforms } from '../layers/starSurface'
import { PLANETS } from '../values'
import { Color } from '../../palette'
import { SEEDED_COVERS, anchoredCover, anchoredLog } from '../covers'

export const legacyStarMetadata = PLANETS.legacyStar

// Above every blob
const CALM_BLOBS = 3
const BUSIEST_BLOBS = 0.01
const [BLOBS, SURFACE, FLARES] = legacyStarMetadata.layers

// Untuned: the cells scroll in whole-disc units, so Scale can't change their speed
const SURFACE_TIME = getMultiplier(SURFACE.size, SURFACE.timeSpeed) * SURFACE.timeK

// The flare lattice is at least 2 cells and one hash reads cells × 1.5, so a loop scrolls 4 or more
export const flareMultiplier = ({ size, timeSpeed }: { size: number, timeSpeed: number }): number =>
    Math.max(Math.round(size), 2) * 2 / timeSpeed

const ORANGE_SURFACE = [
    [0.960784, 1, 0.909804, 1], [1, 0.847059, 0.196078, 1],
    [1, 0.509804, 0.231373, 1], [0.486275, 0.0980392, 0.101961, 1],
] as const
const TEAL_SURFACE = SURFACE.colors
const ORANGE_FLARES = [[1, 0.847059, 0.196078, 1], [0.960784, 1, 0.909804, 1]] as const
const TEAL_FLARES = FLARES.colors

export const legacyStarPalette = (rootSeed: number): Color[] => {
    const even = rootSeed % 2 === 0
    return [...BLOBS.colors, ...(even ? ORANGE_SURFACE : TEAL_SURFACE), ...(even ? ORANGE_FLARES : TEAL_FLARES)]
        .map(([r, g, b, a]) => new Color(r, g, b, a))
}

export const createLegacyStarUniforms = (rootSeed: number) => {
    const pixels = uniform(100.0)
    const rotation = uniform(0.0)
    const seed = seedUniform(rootSeed)
    const ditherMode = createDitherMode()
    const blobs = createStarBlobsUniforms(BLOBS, { planetPixels: pixels, rotation, seed })
    const surface = createStarSurfaceUniforms(SURFACE, { pixels, rotation, seed, ditherMode })
    const flares = createStarFlaresUniforms(FLARES, { planetPixels: pixels, rotation, seed })
    return { pixels, rotation, seed, ditherMode, tuning: createLayerTuning(legacyStarMetadata.layers), blobs, surface, flares }
}
export type LegacyStarUniforms = ReturnType<typeof createLegacyStarUniforms>

export const reseedLegacyStar = (u: LegacyStarUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateLegacyStarTime = (u: LegacyStarUniforms, t: number, pivot = 0): void => {
    const [blobs, , flares] = u.tuning.layers
    u.blobs.time.value = pivot === 0 ? t * layerRate(blobs) : t * layerRate(blobs) + pivot * getMultiplier(blobs.size, blobs.timeSpeed)
    // Negated, because the surface subtracts its scroll
    u.surface.time.value = -(pivot === 0 ? t * SURFACE_TIME : t * SURFACE_TIME + pivot / SURFACE.timeSpeed)
    u.flares.time.value = pivot === 0 ? t * flareMultiplier(flares) * flares.timeK : t * flareMultiplier(flares) * flares.timeK + pivot * flareMultiplier(flares)
}

export const setLegacyStarCustomTime = (u: LegacyStarUniforms, t: number, pivot = 0): void => {
    const [blobs, , flares] = u.tuning.layers
    u.blobs.time.value = pivot === 0 ? t * getMultiplier(blobs.size, blobs.timeSpeed) : turned(t, pivot) * getMultiplier(blobs.size, blobs.timeSpeed)
    u.surface.time.value = -(pivot === 0 ? t * (1.0 / SURFACE.timeSpeed) : turned(t, pivot) * (1.0 / SURFACE.timeSpeed))
    u.flares.time.value = pivot === 0 ? t * flareMultiplier(flares) : turned(t, pivot) * flareMultiplier(flares)
}

const buildLegacyStarLayers = (u: LegacyStarUniforms) => {
    const [blobs, surface, flares] = u.tuning.layers
    return [
        createStarBlobsLayer(blobs, u.blobs),
        createStarSurfaceLayer(surface, u.surface),
        createStarFlaresLayer(flares, u.flares),
    ]
}

export const createLegacyStar = (rootSeed: number) => {
    const uniforms = createLegacyStarUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.legacyStar, (step) => {
        uniforms.blobs.cut.value = anchoredLog(step, CALM_BLOBS, 0.07, BUSIEST_BLOBS)
        uniforms.flares.stormWidth.value = anchoredLog(step, WIDEST_STORM, FLARES.stormWidth, FLARES.stormWidth * NARROWEST_STORM)
    })
    return {
        uniforms,
        ...knob,
        buildLayers: () => buildLegacyStarLayers(uniforms),
        phasePerQuad: () => -SPHERE_CENTER_SLOPE / (SURFACE_TIME * SURFACE.timeSpeed),
    }
}
