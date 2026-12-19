import { uniform } from 'three/tsl'
import { convertSeed } from '../../rng'
import { SEEDED_COVERS, lavaCover } from '../covers'
import { createLightRig } from '../lightRig'
import { createLayerTuning } from '../knobs'
import { getMultiplier, layerPhasePerQuad, layerRate, seedUniform, turned } from '../common'
import { PLANETS, type LayerValues } from '../values'
import { createGroundLayer, createGroundUniforms } from '../layers/ground'
import { createCratersLayer, createCratersUniforms } from '../layers/craters'
import { RIVER_BEND, RIVER_SCALE, createLavaRiversLayer, createLavaRiversUniforms } from '../layers/lavaRivers'

export { lavaCover } from '../covers'

const [LAND, CRATERS, LAVA_RIVERS] = PLANETS.lavaWorld.layers

const fract = (value: number): number => value - Math.floor(value)

const PROBE = 40

/* The river cutoff that puts `cover` of the planet under lava, sampled on the CPU over the disc and the whole loop; one cutoff for every seed leaves some bare and drowns others. */
export const lavaCutoff = (
    [multiplier, directionX, directionY]: readonly [number, number, number], size: number, octaves: number, bias: number, cover: number,
): number => {
    const rand = (x: number, y: number): number =>
        fract(Math.sin(x * directionX + y * directionY) * LAVA_RIVERS.noise.hash * multiplier)
    const ease = (f: number): number => f * f * (3 - 2 * f)
    const wrap = (cell: number, period: number): number => cell - Math.floor(cell / period) * period
    const cells = Math.round(size)
    const fbm = (x: number, y: number, river: boolean): number => {
        let value = 0
        for (let octave = 0; octave < octaves; octave++) {
            const scale = 2 ** octave
            const height = river ? cells * scale : cells
            const width = river ? height : cells * 2
            const [i, j] = [Math.floor(x * scale), Math.floor(y * scale)]
            const [left, right, top, bottom] = [wrap(i, width), wrap(i + 1, width), wrap(j, height), wrap(j + 1, height)]
            const [a, b, c, d] = [rand(left, top), rand(right, top), rand(left, bottom), rand(right, bottom)]
            const [u, v] = [ease(x * scale - i), ease(y * scale - j)]
            value += (a + (b - a) * u + (c - a) * v * (1 - u) + (d - b) * u * v) / scale / 2
        }
        return Math.max(0, value + bias)
    }
    const levels: number[] = []
    for (let cell = 0; cell < PROBE * PROBE; cell++) {
        const [x, y] = [(cell % PROBE + 0.5) / PROBE * 2 - 1, (Math.floor(cell / PROBE) + 0.5) / PROBE * 2 - 1]
        const height = 1 - x * x - y * y
        if (height <= 0) continue
        const bulge = 0.5 / (Math.sqrt(height) + 1)
        const baseX = (x * bulge + 0.5) * size + fract(cell * 0.618034) * cells * 2
        const baseY = (y * bulge + 0.5) * size
        const bend = fbm(baseX, baseY, false) * 2 * Math.PI
        levels.push(fbm(baseX * RIVER_SCALE + Math.cos(bend) * RIVER_BEND, baseY * RIVER_SCALE + Math.sin(bend) * RIVER_BEND, true))
    }
    levels.sort((a, b) => b - a)
    const level = levels[Math.min(levels.length - 1, Math.max(0, Math.floor(levels.length * cover)))]!
    // Cut to 4 decimals, clear of the last-digit sine differences between browsers. At 0 the shader would flood the disc.
    return Math.max(0.0001, Math.round(level * 10_000) / 10_000)
}

export const createLavaWorldUniforms = (rootSeed: number) => {
    const shared = {
        pixels: uniform(LAND.pixels),
        rotation: uniform(0.0),
        rig: createLightRig(true),
        seed: seedUniform(rootSeed),
    }
    const land = createGroundUniforms(LAND, shared)
    const craters = createCratersUniforms(CRATERS, shared)
    const lavaRivers = createLavaRiversUniforms(LAVA_RIVERS, shared)
    const cover = { value: 1 - lavaCover(rootSeed) }
    return { ...shared, cover, tuning: createLayerTuning(PLANETS.lavaWorld.layers, [0, 1, 2]), land, craters, lavaRivers }
}
export type LavaWorldUniforms = ReturnType<typeof createLavaWorldUniforms>

export const reseedLavaWorld = (u: LavaWorldUniforms, rootSeed: number): void => {
    u.seed.value.set(...convertSeed(rootSeed))
}

export const updateLavaWorldTime = (u: LavaWorldUniforms, t: number, pivot = 0): void => {
    const [land, craters, lavaRivers] = u.tuning.layers
    u.land.time.value = pivot === 0 ? t * layerRate(land) : t * layerRate(land) + pivot * getMultiplier(land.size, land.timeSpeed)
    u.craters.time.value = pivot === 0 ? t * layerRate(craters) : t * layerRate(craters) + pivot * getMultiplier(craters.size, craters.timeSpeed)
    u.lavaRivers.time.value = pivot === 0 ? t * layerRate(lavaRivers) : t * layerRate(lavaRivers) + pivot * getMultiplier(lavaRivers.size, lavaRivers.timeSpeed)
}

export const setLavaWorldCustomTime = (u: LavaWorldUniforms, t: number, pivot = 0): void => {
    const [land, craters, lavaRivers] = u.tuning.layers
    u.land.time.value = pivot === 0 ? t * getMultiplier(land.size, land.timeSpeed) : turned(t, pivot) * getMultiplier(land.size, land.timeSpeed)
    u.craters.time.value = pivot === 0 ? t * getMultiplier(craters.size, craters.timeSpeed) : turned(t, pivot) * getMultiplier(craters.size, craters.timeSpeed)
    u.lavaRivers.time.value = pivot === 0 ? t * getMultiplier(lavaRivers.size, lavaRivers.timeSpeed) : turned(t, pivot) * getMultiplier(lavaRivers.size, lavaRivers.timeSpeed)
}

const buildLavaWorldLayers = (u: LavaWorldUniforms) => {
    const [land, craters, lavaRivers] = u.tuning.layers
    return [
        createGroundLayer(land, u.land),
        createCratersLayer(craters, u.craters),
        createLavaRiversLayer(lavaRivers, u.lavaRivers),
    ]
}

export const createLavaWorld = (rootSeed: number) => {
    const uniforms = createLavaWorldUniforms(rootSeed)
    let seed = rootSeed
    const settle = (): void => {
        const { size, octaves, nodes } = uniforms.tuning.layers[2] as LayerValues
        const threshold = uniforms.cover.value
        // 1 - (1 - x) can miss x by a bit, which moves a pixel.
        const share = threshold === SEEDED_COVERS.lavaWorld(seed) ? lavaCover(seed) : 1 - threshold
        // The ends skip the sampled cutoff, which can miss the field's true peak and trough: 2 is above it, 0 floods it.
        uniforms.lavaRivers.riverCutoff.value = share <= 0 ? 2 : share >= 1 ? 0
            : lavaCutoff(uniforms.seed.value.toArray(), size!, octaves!, nodes?.bias.value ?? 0, share)
    }
    settle()
    return {
        uniforms,
        buildLayers: () => buildLavaWorldLayers(uniforms),
        phasePerQuad: () => layerPhasePerQuad(uniforms.tuning.layers[2]),
        settle,
        cover: { uniform: uniforms.cover, forSeed: (next: number) => SEEDED_COVERS.lavaWorld(seed = next) },
    }
}
