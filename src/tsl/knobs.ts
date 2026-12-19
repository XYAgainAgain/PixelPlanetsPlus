import { uniform } from 'three/tsl'
import { isGodotSeed } from '../rng'
import { DEFAULT_KNOBS, hundredths, type PlanetKnobs } from './settings'
import type { LayerValues } from './values'

export { DEFAULT_KNOBS, KNOB_LIMITS, type PlanetKnobs } from './settings'

/* Godot's standing squash is 6 (9.6°), which the slider reads as its default 10 */
export const ringPerspective = (pitch: number, standing: number): number => {
    const tip = Math.abs(pitch)
    const squash = tip === DEFAULT_KNOBS.ringPitch ? standing : 1 / Math.max(0.005, Math.sin(tip * Math.PI / 180))
    return pitch < 0 ? -squash : squash
}

/* A squash that bakes in a viewing angle, taken as 1 / sin(elevation) and leaned by Tip degrees; Tip 0 keeps it exactly */
export const tippedSquash = (standing: number, tip: number): number => {
    if (tip === 0) return standing
    const seen = Math.asin(1 / standing) * 180 / Math.PI + tip
    return 1 / Math.sin(Math.min(90, Math.max(1, seen)) * Math.PI / 180)
}

export const shownCover = (seededThreshold: number): number => hundredths(1 - seededThreshold)

/* A pin equal to the seed's shown cover keeps the exact threshold, so rounding never moves a cloud */
export const coverThreshold = (pinned: number | null, seededThreshold: number): number =>
    pinned === null || pinned === shownCover(seededThreshold) ? seededThreshold : 1 - pinned

type Widened<L> = { readonly [K in keyof L]: L[K] extends number ? number : L[K] }
type TunedLayers<T extends readonly LayerValues[]> = { readonly [K in keyof T]: Widened<T[K]> }

export interface LayerTuning<T extends readonly LayerValues[] = readonly LayerValues[]> {
    readonly layers: TunedLayers<T>
    /* Returns true when the shaders must be rebuilt */
    setSeed: (rootSeed: number) => boolean
    /* As setSeed; while settled is false, crossing the defaults keeps the live shaders */
    set: (knobs: PlanetKnobs, settled: boolean) => boolean
}

// n octaves average (1 - 2^-n) / 2; restoring the base mean keeps coverage and brightness fixed while Detail changes roughness
const octaveBias = (base: number, octaves: number): number => (2 ** -octaves - 2 ** -base) / 2

// The CPU loop rates and the shader must round the same size: cut to 4 decimals, clear of float32 error
const scaledSize = (size: number, scale: number): number => Math.round(size / scale * 10_000) / 10_000

/* Defaults keep size and octaves as constants, so knobless links compile Godot's exact shaders; others use uniforms */
export const createLayerTuning = <const T extends readonly LayerValues[]>(base: T, ground: readonly number[] = []): LayerTuning<T> => {
    // Speed goes as round(size)/size, so every ground layer takes the largest one's ratio to stay locked
    const reference = ground.reduce((best, index) => base[index]!.size! > base[best]!.size! ? index : best, ground[0] ?? -1)
    const scale = uniform(1.0)
    const seedsNoise = base.some((layer) => layer.noise)
    const live = base.map((layer) => {
        const bias = uniform(0.0)
        return {
            ...layer,
            ...(layer.noise && { noise: { ...layer.noise, minimumPeriod: 2, octaveBias: bias, seeded: false } }),
            nodes: { scale, size: uniform(layer.size ?? 1), octaves: uniform(layer.octaves ?? 1, 'int'), bias },
        }
    })
    const seededBase = base.map((layer) => ({ ...layer, ...(layer.noise && { noise: { ...layer.noise, seeded: true } }) }))
    const tip = uniform(0.0)
    let active = false
    let seeded = false
    let tipped = false
    return {
        get layers() {
            const chosen = active ? live : seeded ? seededBase : base
            return (tipped ? chosen.map((layer) => ({ ...layer, tip })) : chosen) as TunedLayers<T>
        },
        setSeed: (rootSeed) => {
            if (!seedsNoise || seeded === !isGodotSeed(rootSeed)) return false
            seeded = !seeded
            for (const { noise } of live) if (noise) noise.seeded = seeded
            return true
        },
        set: (knobs, settled) => {
            scale.value = knobs.scale
            tip.value = knobs.tip * Math.PI / 180
            const sizeRef = reference < 0 ? 0 : scaledSize(base[reference]!.size!, knobs.scale)
            const cellsRef = Math.max(1, Math.round(sizeRef))
            live.forEach((layer, index) => {
                const { size, octaves } = base[index]!
                if (size !== undefined) {
                    const scaled = scaledSize(size, knobs.scale)
                    const cells = Math.max(1, Math.round(scaled))
                    // At most the reference's cells, so size rounds back to cells on the CPU and in the shader
                    layer.nodes.size.value = layer.size = !ground.includes(index) ? scaled
                        : cells === cellsRef ? sizeRef : cells * sizeRef / cellsRef
                }
                if (octaves === undefined) return
                layer.nodes.octaves.value = layer.octaves = Math.max(1, octaves + knobs.detail)
                layer.nodes.bias.value = octaveBias(octaves, layer.octaves)
            })
            const wanted = knobs.scale !== 1 || knobs.detail !== 0 || (active && !settled)
            const wantedTip = knobs.tip !== 0 || (tipped && !settled)
            if (wanted === active && wantedTip === tipped) return false
            active = wanted
            tipped = wantedTip
            return true
        },
    }
}
