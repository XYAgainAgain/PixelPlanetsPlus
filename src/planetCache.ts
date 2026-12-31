import { Mesh } from 'three/webgpu'
import { DEFAULT_DITHER, DEFAULT_LOOK } from './tsl/lightRig'
import { createPlanet, standingLight, type PlanetRuntime } from './tsl/registry'
import { isDisk } from './tsl/ring/spec'
import type { PlanetKnobs } from './tsl/settings'
import type { PlanetValues } from './tsl/values'

// Drivers don't expose pipeline sizes, so meshes stand in.
const MAX_WORLDS = 3
const MAX_MESHES = 24
const eligible = (body: PlanetValues): boolean => !body.solid && !body.beamBake

const countMeshes = (planet: PlanetRuntime): number => {
    let meshes = 0
    planet.group.traverse((node) => { if (node instanceof Mesh) meshes += 1 })
    return meshes
}

const previewKeyOf = (seed: number, knobs: PlanetKnobs): string =>
    JSON.stringify([seed, knobs.scale, knobs.detail, knobs.tip, knobs.atmosphere ?? null, knobs.gas ?? null, knobs.ash ?? null, knobs.flora ?? null, knobs.star ?? null, knobs.dead ?? null, knobs.rings ?? null, knobs.group ?? null])
// A lone star's runtime can't take a group
const keyOf = (name: string, { group }: PlanetKnobs): string => group ? `${name} Group` : name

export const createPlanetCache = () => {
    const saved = new Map<string, { planet: PlanetRuntime, meshes: number, previewKey: string | null, visited: boolean }>()
    const discard = (name: string): void => {
        saved.get(name)?.planet.dispose()
        saved.delete(name)
    }
    const evict = (): void => {
        const older = [...saved].slice(0, -1)
        const order = [...older.filter(([, { visited }]) => !visited), ...older.filter(([, { visited }]) => visited)]
        let total = [...saved.values()].reduce((sum, entry) => sum + entry.meshes, 0)
        for (const [name, { meshes }] of order) {
            if (saved.size <= MAX_WORLDS && total <= MAX_MESHES) break
            total -= meshes
            discard(name)
        }
    }
    const retire = (planet: PlanetRuntime): void => {
        if (!eligible(planet.metadata)) return planet.dispose()
        const name = keyOf(planet.metadata.name, planet.knobs())
        // Release rock instances and shrink shadow targets before parking the materials.
        planet.ring?.set([])
        const meshes = countMeshes(planet)
        if (meshes > MAX_MESHES) return planet.dispose()
        discard(name)
        saved.set(name, { planet, meshes, previewKey: null, visited: true })
        evict()
    }
    return {
        retire,
        clear: (): void => { for (const key of saved.keys()) discard(key) },
        preview: (body: PlanetValues, seed: number, dressed: PlanetKnobs): PlanetRuntime | undefined => {
            if (!eligible(body)) return
            // Rings wait for a visit, except the Disk that a star draws itself.
            const knobs = { ...dressed, rings: body.starType ? dressed.rings?.filter(isDisk) : undefined }
            const key = previewKeyOf(seed, knobs)
            const name = keyOf(body.name, knobs)
            const existing = saved.get(name)
            if (existing) {
                saved.delete(name)
                saved.set(name, existing)
                if (existing.previewKey !== key) {
                    existing.planet.reseed(seed)
                    existing.planet.setKnobs(knobs)
                    existing.previewKey = key
                    existing.meshes = countMeshes(existing.planet)
                    if (existing.meshes > MAX_MESHES) {
                        discard(name)
                        return
                    }
                    evict()
                }
                return existing.planet
            }
            const planet = createPlanet(body.name, seed, knobs)
            const meshes = countMeshes(planet)
            if (meshes > MAX_MESHES) {
                planet.dispose()
                return
            }
            saved.set(name, { planet, meshes, previewKey: key, visited: false })
            evict()
            return planet
        },
        take: (name: string, seed: number, knobs: PlanetKnobs): PlanetRuntime => {
            const key = keyOf(name, knobs)
            const planet = saved.get(key)?.planet
            if (!planet) return createPlanet(name, seed, knobs)
            saved.delete(key)
            planet.reseed(seed)
            planet.palette.reset()
            planet.pixels.value = planet.metadata.layers[0]!.pixels / planet.metadata.layers[0]!.quadScale
            planet.rotation.value = 0
            planet.setDither(DEFAULT_DITHER)
            planet.setLook(DEFAULT_LOOK)
            planet.lights?.set([standingLight(planet.metadata)])
            planet.ring?.setRingHidden(false)
            planet.setKnobs(knobs)
            planet.metadata.layers.forEach((_, index) => planet.setLayerVisible(index, true))
            return planet
        },
    }
}
