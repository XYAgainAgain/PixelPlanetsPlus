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

export const starMetadata = PLANETS.star

// The blobs' cutoff at Cover 0, above every blob, and at Cover 1
const CALM_BLOBS = 3
const BUSIEST_BLOBS = 0.01
const [BLOBS, SURFACE, FLARES] = starMetadata.layers

// Untuned on purpose: the cells scroll in whole-disc units, so their speed must not follow Scale.
const SURFACE_TIME = getMultiplier(SURFACE.size, SURFACE.timeSpeed) * SURFACE.timeK

// The tuned flare lattice is at least 2 cells and one hash reads cells × 1.5, so a loop scrolls 4 or more to wrap both.
export const flareMultiplier = ({ size, timeSpeed }: { size: number, timeSpeed: number }): number =>
    Math.max(Math.round(size), 2) * 2 / timeSpeed

const ORANGE_SURFACE = [
    [0.960784, 1, 0.909804, 1], [1, 0.847059, 0.196078, 1],
    [1, 0.509804, 0.231373, 1], [0.486275, 0.0980392, 0.101961, 1],
] as const
const TEAL_SURFACE = SURFACE.colors
const ORANGE_FLARES = [[1, 0.847059, 0.196078, 1], [0.960784, 1, 0.909804, 1]] as const
const TEAL_FLARES = FLARES.colors

/* The seed's colors in palette order: blobs, surface, flares. Even seeds give an orange star. */
export const starPalette = (rootSeed: number): Color[] => {
    const even = rootSeed % 2 === 0
    return [...BLOBS.colors, ...(even ? ORANGE_SURFACE : TEAL_SURFACE), ...(even ? ORANGE_FLARES : TEAL_FLARES)]
        .map(([r, g, b, a]) => new Color(r, g, b, a))
}

export const createStarUniforms = (rootSeed: number) => {
    const pixels = uniform(100.0)
    const rotation = uniform(0.0)
    const seed = seedUniform(rootSeed)
    const ditherMode = createDitherMode()
    const blobs = createStarBlobsUniforms(BLOBS, { planetPixels: pixels, rotation, seed })
    const surface = createStarSurfaceUniforms(SURFACE, { pixels, rotation, seed, ditherMode })
    const flares = createStarFlaresUniforms(FLARES, { planetPixels: pixels, rotation, seed })
    return { pixels, rotation, seed, ditherMode, tuning: createLayerTuning(starMetadata.layers), blobs, surface, flares }
}
export type StarUniforms = ReturnType<typeof createStarUniforms>

export const reseedStar = (u: StarUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateStarTime = (u: StarUniforms, t: number, pivot = 0): void => {
    const [blobs, , flares] = u.tuning.layers
    u.blobs.time.value = pivot === 0 ? t * layerRate(blobs) : t * layerRate(blobs) + pivot * getMultiplier(blobs.size, blobs.timeSpeed)
    // Negated: the surface subtracts its scroll, so this slides the near side left as the phase rises
    u.surface.time.value = -(pivot === 0 ? t * SURFACE_TIME : t * SURFACE_TIME + pivot / SURFACE.timeSpeed)
    u.flares.time.value = pivot === 0 ? t * flareMultiplier(flares) * flares.timeK : t * flareMultiplier(flares) * flares.timeK + pivot * flareMultiplier(flares)
}

export const setStarCustomTime = (u: StarUniforms, t: number, pivot = 0): void => {
    const [blobs, , flares] = u.tuning.layers
    u.blobs.time.value = pivot === 0 ? t * getMultiplier(blobs.size, blobs.timeSpeed) : turned(t, pivot) * getMultiplier(blobs.size, blobs.timeSpeed)
    u.surface.time.value = -(pivot === 0 ? t * (1.0 / SURFACE.timeSpeed) : turned(t, pivot) * (1.0 / SURFACE.timeSpeed))
    u.flares.time.value = pivot === 0 ? t * flareMultiplier(flares) : turned(t, pivot) * flareMultiplier(flares)
}

const buildStarLayers = (u: StarUniforms) => {
    const [blobs, surface, flares] = u.tuning.layers
    return [
        createStarBlobsLayer(blobs, u.blobs),
        createStarSurfaceLayer(surface, u.surface),
        createStarFlaresLayer(flares, u.flares),
    ]
}

export const createStar = (rootSeed: number) => {
    const uniforms = createStarUniforms(rootSeed)
    const knob = anchoredCover(SEEDED_COVERS.star, (step) => {
        uniforms.blobs.cut.value = anchoredLog(step, CALM_BLOBS, 0.07, BUSIEST_BLOBS)
        uniforms.flares.stormWidth.value = anchoredLog(step, WIDEST_STORM, FLARES.stormWidth, FLARES.stormWidth * NARROWEST_STORM)
    })
    return {
        uniforms,
        ...knob,
        buildLayers: () => buildStarLayers(uniforms),
        phasePerQuad: () => -SPHERE_CENTER_SLOPE / (SURFACE_TIME * SURFACE.timeSpeed),
    }
}
