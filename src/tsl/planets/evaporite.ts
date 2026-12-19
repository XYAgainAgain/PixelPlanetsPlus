import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { layerPhasePerQuad, turned } from '../common'
import { createRng, deriveSeed } from '../../rng'
import { PLANETS } from '../values'
import { anchored, anchoredCover } from '../covers'
import { BONE_DRY, brineLevel, createPlayaUniforms, probeElevation } from '../layers/playaField'
import { createSaltFlatsLayer, createSaltFlatsUniforms } from '../layers/saltFlats'
import { createSaltCracksLayer, createSaltCracksUniforms } from '../layers/saltCracks'
import { createTerracesLayer, createTerracesUniforms } from '../layers/terraces'
import { createBrinePoolsLayer, createBrinePoolsUniforms } from '../layers/brinePools'

const [FLATS, CRACKS, TERRACES, BRINE] = PLANETS.evaporite.layers

const range = (rng: () => number, low: number, high: number): number => low + rng() * (high - low)

const drynessFor = (seed: number): number => range(createRng(deriveSeed(seed, 22)).next, ...BRINE.cloudCoverRange)

const drawLand = (next: () => number, seed: number) => {
    const hashSeed = Math.floor(next() * 2 ** 31)
    const roughness = range(next, 0.35, 0.68)
    const amplitudes = Array.from({ length: FLATS.octaves }, (_, octave) => roughness ** octave)
    return {
        hashSeed, roughness,
        sway: range(next, 0, 2 * Math.PI),
        swing: Math.hypot(...amplitudes) / amplitudes.reduce((sum, amplitude) => sum + amplitude),
        coast: range(next, 0.05, 0.19),
        stepHeight: range(next, 0.04, 0.075),
        waterline: brineLevel(drynessFor(seed)),
        ringHeight: range(next, 0.028, 0.042),
        ringCount: Math.floor(range(next, 2, 3.8)),
        polygons: Math.floor(range(next, 3, 6)),
        wind: Math.max(0, range(next, -0.6, 0.8)),
    }
}
type EvaporiteLand = ReturnType<typeof drawLand>

const VIEWS = 8
const MOST_DRAWS = 40
const PROBE = 16

/* The shares of the disc under brine and above the coast, from evenly spaced views around the planet. */
export const landShares = ({ hashSeed, roughness, sway, swing, coast, waterline }: EvaporiteLand): readonly { brine: number, land: number }[] => {
    const { size, octaves } = FLATS
    const weights = Array.from({ length: octaves }, (_, octave) => roughness ** octave)
    const gain = swing / Math.hypot(...weights)
    return Array.from({ length: VIEWS }, (_, view) => {
        const shares = { brine: 0, land: 0 }
        let cells = 0
        for (let cell = 0; cell < PROBE * PROBE; cell++) {
            const [x, y] = [(cell % PROBE + 0.5) / PROBE * 2 - 1, (Math.floor(cell / PROBE) + 0.5) / PROBE * 2 - 1]
            const height = 1 - x * x - y * y
            if (height <= 0) continue
            cells++
            const bulge = 0.5 / (Math.sqrt(height) + 1)
            const level = probeElevation((x * bulge + 0.5 + view * 2 / VIEWS) * size, (y * bulge + 0.5) * size, size, hashSeed, sway, weights) * gain
            if (level < waterline) shares.brine++
            if (level >= coast) shares.land++
        }
        return { brine: shares.brine / cells, land: shares.land / cells }
    })
}

/* Redraws noise seeds that leave a side bare or drowned, until every side has something to see or MOST_DRAWS is reached. */
export const landForSeed = (rootSeed: number): EvaporiteLand => {
    const { next } = createRng(deriveSeed(rootSeed, 21))
    for (let attempt = 1; ; attempt++) {
        const land = drawLand(next, rootSeed)
        const views = landShares(land)
        const mean = (key: 'brine' | 'land'): number => views.reduce((sum, view) => sum + view[key], 0) / VIEWS
        const good = views.every(({ brine, land: high }) => brine + high > 0.18 && brine < 0.55 && high < 0.6)
        if (attempt === MOST_DRAWS || (good && mean('brine') > 0.05 && mean('land') > 0.06)) return land
    }
}

export const createEvaporiteUniforms = () => {
    const playa = createPlayaUniforms(createLightRig(true))
    return {
        ...playa,
        tuning: createLayerTuning(PLANETS.evaporite.layers),
        flats: createSaltFlatsUniforms(FLATS, playa),
        cracks: createSaltCracksUniforms(CRACKS, playa),
        terraces: createTerracesUniforms(TERRACES, playa),
        brine: createBrinePoolsUniforms(BRINE, playa),
    }
}
export type EvaporiteUniforms = ReturnType<typeof createEvaporiteUniforms>

export const reseedEvaporite = (u: EvaporiteUniforms, rootSeed: number): void => {
    const land = landForSeed(rootSeed)
    for (const key of Object.keys(land) as (keyof EvaporiteLand)[]) u[key].value = land[key]
}

export const updateEvaporiteTime = (u: EvaporiteUniforms, t: number, pivot = 0): void => {
    setEvaporiteCustomTime(u, t * u.tuning.layers[0].timeK, pivot)
}

export const setEvaporiteCustomTime = (u: EvaporiteUniforms, t: number, pivot = 0): void => {
    u.scroll.value = (pivot === 0 ? t - Math.floor(t) : turned(t, pivot)) * 2 * Math.round(u.tuning.layers[0].size)
}

export const createEvaporite = (rootSeed: number) => {
    const uniforms = createEvaporiteUniforms()
    reseedEvaporite(uniforms, rootSeed)
    const knob = anchoredCover(drynessFor, (step, seeded) => { uniforms.dryness.value = anchored(step, BONE_DRY, seeded, 0) })
    return {
        uniforms,
        ...knob,
        buildLayers: () => {
            const [flats, cracks, terraces, brine] = uniforms.tuning.layers
            return [
                createSaltFlatsLayer(flats, uniforms.flats),
                createSaltCracksLayer(cracks, uniforms.cracks),
                createTerracesLayer(terraces, uniforms.terraces),
                createBrinePoolsLayer(brine, uniforms.brine),
            ]
        },
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[0]),
    }
}
