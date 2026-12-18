import { Group, Mesh, type Camera, type Material, type Object3D, type Vector4, type WebGPURenderer } from 'three/webgpu'
import { Color } from '../palette'
import { createPaletteController, type PaletteController, type PaletteTarget } from '../paletteSystem'
import { DEFAULT_KNOBS, coverThreshold, shownCover, type LayerTuning, type PlanetKnobs } from './knobs'
import { layerPhasePerQuad } from './common'
import { trimDisc } from './discMesh'
import {
    DEFAULT_DITHER, DEFAULT_LOOK, DITHER_MODES, MAX_LIGHTS, defaultLight, writeLightRig,
    type DitherMode, type LightRig, type LightSource, type PlanetLook,
} from './lightRig'
import type { PlanetValues } from './values'
import type { SolidBody } from './rock/body'
import { createAsteroid, asteroidMetadata } from './planets/asteroid'
import { createBlackHole, blackHoleMetadata, reseedBlackHole, setBlackHoleCustomTime, updateBlackHoleTime } from './planets/blackHole'
import { createEvaporite, reseedEvaporite, setEvaporiteCustomTime, updateEvaporiteTime } from './planets/evaporite'
import { evaporitePalette } from './planets/evaporitePalette'
import { createGalaxy, galaxyMetadata, reseedGalaxy, setGalaxyCustomTime, updateGalaxyTime } from './planets/galaxy'
import { createGasGiant1, gasGiant1Metadata, reseedGasGiant1, setGasGiant1CustomTime, updateGasGiant1Time } from './planets/gasGiant1'
import { createGasGiant2, gasGiant2Metadata, reseedGasGiant2, setGasGiant2CustomTime, updateGasGiant2Time } from './planets/gasGiant2'
import { createIceWorld, reseedIceWorld, setIceWorldCustomTime, updateIceWorldTime } from './planets/iceWorld'
import { createIslands, reseedIslands, setIslandsCustomTime, updateIslandsTime } from './planets/islands'
import { createLavaWorld, reseedLavaWorld, setLavaWorldCustomTime, updateLavaWorldTime } from './planets/lavaWorld'
import { createLegacyAsteroid, legacyAsteroidMetadata, reseedLegacyAsteroid, setLegacyAsteroidCustomTime, updateLegacyAsteroidTime } from './planets/legacyAsteroid'
import { createNoAtmosphere, reseedNoAtmosphere, setNoAtmosphereCustomTime, updateNoAtmosphereTime } from './planets/noAtmosphere'
import { createPulsar, pulsarMetadata } from './planets/pulsar'
import { createStar, starMetadata, starPalette, reseedStar, setStarCustomTime, updateStarTime } from './planets/star'
import { createTerranDry, terranDryMetadata, reseedTerranDry, setTerranDryCustomTime, updateTerranDryTime } from './planets/terranDry'
import { createTerranWet, terranWetMetadata, reseedTerranWet, setTerranWetCustomTime, updateTerranWetTime } from './planets/terranWet'
import { PLANETS, type PlanetTypeId } from './values'

export interface QuadPoint {
    readonly x: number
    readonly y: number
}

interface NumberUniform {
    value: number
}

export interface PlanetLights {
    get: () => readonly LightSource[]
    /* Replaces the whole list; throws past MAX_LIGHTS */
    set: (lights: readonly LightSource[]) => void
}

export interface PlanetRuntime {
    group: Group
    pixels: NumberUniform
    rotation: NumberUniform
    lights?: PlanetLights
    metadata: PlanetValues
    reseed: (seed: number) => void
    updateTime: (time: number) => void
    /* 0–1 is one loop of every layer */
    setExportPhase: (phase: number) => void
    /* Live-view phase units */
    setStillPhase: (phase: number) => void
    setDither: (mode: DitherMode) => void
    /* Does nothing on self-lit bodies */
    setLook: (look: PlanetLook) => void
    /* settled: false mid-drag, so crossing a default does not recompile shaders */
    setKnobs: (knobs: PlanetKnobs, settled?: boolean) => void
    /* Knob units: seeded to 2 decimals, or pinned; null without a Cover knob */
    cover: () => number | null
    hasRing: boolean
    /* Keeps the surface under a pointer moving between two quad uvs */
    dragPhase: (from: QuadPoint, to: QuadPoint) => number
    phasePerQuad: () => number
    // Phase per second at Speed 0.1
    phaseRate: number
    setLayerVisible: (index: number, visible: boolean) => void
    palette: PaletteController
    /* Grows with every picture change except pixels, rotation, or time */
    revision: () => number
    // Only on a body that turns in 3D under a drag, where dragPhase and phasePerQuad don't apply
    solid?: SolidBody
    /* Runs before each render into a side×side target, after time, tilt, and pixels are set; no timing means a still */
    prepareFrame?: (renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming) => void
    // Degrees
    dragTip?: (from: QuadPoint, to: QuadPoint) => number
    knobs: () => PlanetKnobs
    /* Frees GPU resources once no shader build holds them */
    dispose: () => void
}

/* One phase unit plays in loopSeconds */
export interface FrameTiming {
    readonly loopSeconds: number
    readonly frameSeconds: number
}

interface CommonUniforms {
    pixels: NumberUniform
    rotation: NumberUniform
    // A self-lit body has no rig, so it holds the dither mode alone
    rig?: LightRig
    ditherMode?: NumberUniform
    tuning: LayerTuning
}

interface CreatedPlanet<U> {
    uniforms: U
    // One object per entry in the metadata's layers
    buildLayers: () => Object3D[]
    // forSeed returns a threshold: 1 − cover
    cover?: { uniform: NumberUniform, forSeed: (seed: number) => number }
    aimRing?: (knobs: PlanetKnobs) => void
    onKnobs?: (knobs: PlanetKnobs) => void
    paletteForSeed?: (seed: number) => Color[]
    onLights?: (lights: readonly LightSource[]) => void
    // From the layer the eye follows; absent with no scrolling surface
    phasePerQuad?: () => number
    // Turns in the picture plane, one turn per phase unit
    turns?: boolean
    phaseRate?: number
    solid?: SolidBody
    dragPhase?: (from: QuadPoint, to: QuadPoint) => number
    prepareFrame?: PlanetRuntime['prepareFrame']
    dragTip?: PlanetRuntime['dragTip']
    // Grows when the picture changes for a reason no setter sees
    revision?: () => number
    dispose?: () => void
    settle?: () => void
    // Custom time takes live units and skips live-only extras such as the pulsar's calming
    stillOnCustomTime?: boolean
}

const meshesOf = (layer: Object3D): Mesh[] => {
    const meshes: Mesh[] = []
    layer.traverse((object) => { if (object instanceof Mesh) meshes.push(object) })
    return meshes
}

// Swirling bodies have no surface to follow the pointer, so they spin at the Islands pace
const STILL_PHASE_PER_QUAD = layerPhasePerQuad(PLANETS.islands.layers[1])

// 4 decimals, as links carry
const standingLight = (metadata: PlanetValues): LightSource => {
    const [x, y] = metadata.layers[0]!.lightOrigin ?? [0.5, 0.5]
    const local = (value: number): number => Math.round((value - 0.5) * 1e4) / 1e4
    return defaultLight([local(x), local(y)])
}

// Quad units; nearer the center, a pointer has no usable angle
const TURN_DEAD_ZONE = 0.03

const turnPhase = (from: QuadPoint, to: QuadPoint): number => {
    const [ax, ay, bx, by] = [from.x - 0.5, from.y - 0.5, to.x - 0.5, to.y - 0.5]
    if (Math.min(Math.hypot(ax, ay), Math.hypot(bx, by)) < TURN_DEAD_ZONE) return 0
    // The shader turns its sample points, so the picture turns the other way.
    return -Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (2 * Math.PI)
}

const builds = new WeakMap<Mesh, Promise<unknown>>()

/* Keeps what a mesh draws with until the build ends. The build must never reject. */
export const holdWhileBuilding = (mesh: Mesh, build: Promise<void>): void => {
    const held = Promise.all([builds.get(mesh), build]).then(() => {
        if (builds.get(mesh) === held) builds.delete(mesh)
    })
    builds.set(mesh, held)
}

export const afterBuilds = (meshes: readonly Mesh[], free: () => void): void => {
    const running = meshes.flatMap((mesh) => builds.get(mesh) ?? [])
    if (running.length === 0) free()
    else void Promise.all(running).then(free)
}

const runtime = <U extends CommonUniforms>(
    metadata: PlanetValues,
    created: CreatedPlanet<U>,
    reseed: (uniforms: U, seed: number) => void,
    updateTime: (uniforms: U, time: number) => void,
    setExportPhase: (uniforms: U, phase: number) => void,
    paletteGroups: readonly (readonly PaletteTarget[])[],
    rootSeed: number,
    onLayerVisibilityChange: (index: number, visible: boolean) => void = () => {},
): PlanetRuntime => {
    let revision = 0
    const revises = <A extends unknown[]>(change: (...args: A) => void) => (...args: A): void => {
        revision += 1
        change(...args)
    }
    const palette = createPaletteController(metadata.name, rootSeed,
        paletteGroups.map((targets) => targets.map(({ read, write }) => ({ read, write: revises(write) }))), created.paletteForSeed)
    const { cover } = created
    const { tuning } = created.uniforms
    tuning.setSeed(rootSeed)
    const layers = created.buildLayers()
    const meshes = layers.flatMap(meshesOf)
    // Transparent quads share z=0, so renderOrder sets the Godot stacking
    layers.forEach((layer, index) => { layer.renderOrder = index })
    const group = new Group()
    group.add(...layers)
    let currentSeed = rootSeed
    let pinnedCover: number | null = null
    let knobsSet = DEFAULT_KNOBS
    const { rig, ditherMode } = created.uniforms
    let lights: readonly LightSource[] = [standingLight(metadata)]
    let look = DEFAULT_LOOK
    let dither = DEFAULT_DITHER
    const applyLighting = (): void => {
        if (rig) writeLightRig(rig, lights, look, dither)
        created.onLights?.(lights)
        if (ditherMode) ditherMode.value = DITHER_MODES.indexOf(dither)
    }
    applyLighting()
    const applyCover = (): void => {
        if (cover) cover.uniform.value = coverThreshold(pinnedCover, cover.forSeed(currentSeed))
    }
    const rebuild = (): void => {
        created.buildLayers().flatMap(meshesOf).forEach((rebuilt, index) => {
            const mesh = meshes[index]!
            const outgoing = mesh.material as Material
            mesh.material = rebuilt.material
            afterBuilds([mesh], () => { outgoing.dispose() })
            rebuilt.geometry.dispose()
        })
    }
    return {
        group,
        pixels: {
            get value() { return created.uniforms.pixels.value },
            set value(pixels) {
                created.uniforms.pixels.value = pixels
                for (const mesh of meshes) trimDisc(mesh, pixels, afterBuilds)
            },
        },
        rotation: created.uniforms.rotation,
        ...(rig && {
            lights: {
                get: () => lights,
                set: revises((next: readonly LightSource[]) => {
                    if (next.length > MAX_LIGHTS) throw new RangeError(`expected at most ${MAX_LIGHTS} lights`)
                    lights = next
                    applyLighting()
                }),
            },
        }),
        metadata,
        reseed: revises((seed: number) => {
            reseed(created.uniforms, seed)
            if (tuning.setSeed(seed)) rebuild()
            palette.setSeed(seed)
            currentSeed = seed
            applyCover()
            created.settle?.()
        }),
        updateTime: (time) => { updateTime(created.uniforms, time) },
        setExportPhase: (phase) => { setExportPhase(created.uniforms, phase) },
        setStillPhase: (phase) => { (created.stillOnCustomTime ? setExportPhase : updateTime)(created.uniforms, phase) },
        setDither: revises((mode: DitherMode) => {
            dither = mode
            applyLighting()
        }),
        setLook: revises((next: PlanetLook) => {
            look = next
            applyLighting()
        }),
        setKnobs: revises((knobs: PlanetKnobs, settled = true) => {
            knobsSet = knobs
            pinnedCover = knobs.cover
            applyCover()
            created.aimRing?.(knobs)
            created.onKnobs?.(knobs)
            const stale = tuning.set(knobs, settled)
            created.settle?.()
            if (stale) rebuild()
        }),
        cover: () => cover ? pinnedCover ?? shownCover(cover.forSeed(currentSeed)) : null,
        hasRing: created.aimRing !== undefined,
        dragPhase: (from, to) => {
            if (created.dragPhase) return created.dragPhase(from, to)
            if (created.turns) return turnPhase(from, to)
            if (!created.phasePerQuad) return (to.x - from.x) * STILL_PHASE_PER_QUAD
            // The surface scrolls only along its tilted equator
            const tilt = created.uniforms.rotation.value
            return ((to.x - from.x) * Math.cos(tilt) - (to.y - from.y) * Math.sin(tilt)) * created.phasePerQuad()
        },
        // A turning body's rim travels π quad widths per turn.
        phasePerQuad: () => created.turns ? 1 / Math.PI : created.phasePerQuad?.() ?? STILL_PHASE_PER_QUAD,
        phaseRate: created.phaseRate ?? 1,
        setLayerVisible: revises((index: number, visible: boolean) => {
            group.children[index]!.visible = visible
            onLayerVisibilityChange(index, visible)
        }),
        palette,
        revision: () => revision + (created.solid?.revision() ?? 0) + (created.revision?.() ?? 0),
        ...(created.solid && { solid: created.solid }),
        ...(created.prepareFrame && { prepareFrame: created.prepareFrame }),
        ...(created.dragTip && { dragTip: created.dragTip }),
        knobs: () => knobsSet,
        dispose: () => {
            group.removeFromParent()
            afterBuilds(meshes, () => {
                for (const mesh of meshes) {
                    mesh.geometry.dispose()
                    ;(mesh.material as Material).dispose()
                }
                created.dispose?.()
            })
        },
    }
}

const vectorTargets = (vectors: readonly Vector4[]): PaletteTarget[] => vectors.map((vector) => ({
    read: () => new Color(vector.x, vector.y, vector.z, vector.w),
    write: (color) => { vector.set(color.r, color.g, color.b, color.a) },
}))

const uniformTargets = (uniforms: readonly { value: Vector4 }[]): PaletteTarget[] =>
    vectorTargets(uniforms.map((entry) => entry.value))

const arrayTargets = (array: readonly unknown[]): PaletteTarget[] => vectorTargets(array as readonly Vector4[])

// Menu order
export const PLANET_FACTORIES = [
    { metadata: PLANETS.islands, create: (seed: number) => {
        const p = createIslands(seed)
        return runtime(PLANETS.islands, p, reseedIslands, updateIslandsTime, setIslandsCustomTime, [
                uniformTargets(p.uniforms.water.colors), uniformTargets(p.uniforms.land.colors),
                uniformTargets(p.uniforms.clouds.colors), uniformTargets(p.uniforms.atmosphere.colors),
            ], seed)
    } },
    { metadata: terranWetMetadata, create: (seed: number) => {
        const p = createTerranWet(seed)
        return runtime(terranWetMetadata, p, reseedTerranWet, updateTerranWetTime, setTerranWetCustomTime,
            [uniformTargets(p.uniforms.land.colors), uniformTargets(p.uniforms.clouds.colors)], seed)
    } },
    { metadata: terranDryMetadata, create: (seed: number) => {
        const p = createTerranDry(seed)
        return runtime(terranDryMetadata, p, reseedTerranDry, updateTerranDryTime, setTerranDryCustomTime,
            [arrayTargets(p.uniforms.land.colors.array), uniformTargets(p.uniforms.dust.colors)], seed)
    } },
    { metadata: PLANETS.evaporite, create: (seed: number) => {
        const p = createEvaporite(seed)
        return runtime(PLANETS.evaporite, { ...p, paletteForSeed: evaporitePalette }, reseedEvaporite, updateEvaporiteTime, setEvaporiteCustomTime, [
                uniformTargets(p.uniforms.flats.colors), uniformTargets(p.uniforms.cracks.colors),
                uniformTargets(p.uniforms.terraces.colors), uniformTargets(p.uniforms.brine.colors),
            ], seed, (index, visible) => {
                if (index === 2) p.uniforms.terracesShown.value = visible ? 1 : 0
                if (index === 3) p.uniforms.brineShown.value = visible ? 1 : 0
            })
    } },
    { metadata: PLANETS.iceWorld, create: (seed: number) => {
        const p = createIceWorld(seed)
        return runtime(PLANETS.iceWorld, p, reseedIceWorld, updateIceWorldTime, setIceWorldCustomTime,
            [uniformTargets(p.uniforms.land.colors), uniformTargets(p.uniforms.lakes.colors), uniformTargets(p.uniforms.clouds.colors)], seed)
    } },
    { metadata: PLANETS.lavaWorld, create: (seed: number) => {
        const p = createLavaWorld(seed)
        return runtime(PLANETS.lavaWorld, p, reseedLavaWorld, updateLavaWorldTime, setLavaWorldCustomTime,
            [uniformTargets(p.uniforms.land.colors), uniformTargets(p.uniforms.craters.colors), uniformTargets(p.uniforms.lavaRivers.colors)], seed)
    } },
    { metadata: PLANETS.noAtmosphere, create: (seed: number) => {
        const p = createNoAtmosphere(seed)
        return runtime(PLANETS.noAtmosphere, p, reseedNoAtmosphere, updateNoAtmosphereTime, setNoAtmosphereCustomTime,
            [uniformTargets(p.uniforms.ground.colors), uniformTargets(p.uniforms.craters.colors)], seed)
    } },
    { metadata: asteroidMetadata, create: (seed: number) => {
        const p = createAsteroid(seed, afterBuilds)
        return runtime(asteroidMetadata, { ...p, stillOnCustomTime: true }, p.reseed, p.updateTime, p.setCustomTime, [uniformTargets(p.uniforms.colors)], seed)
    } },
    { metadata: gasGiant1Metadata, create: (seed: number) => {
        const p = createGasGiant1(seed)
        return runtime(gasGiant1Metadata, p, reseedGasGiant1, updateGasGiant1Time, setGasGiant1CustomTime,
            [uniformTargets(p.uniforms.cloud.colors), uniformTargets(p.uniforms.cloud2.colors)], seed)
    } },
    { metadata: gasGiant2Metadata, create: (seed: number) => {
        const p = createGasGiant2(seed)
        return runtime(gasGiant2Metadata, p, reseedGasGiant2, updateGasGiant2Time, setGasGiant2CustomTime, [
                uniformTargets(p.uniforms.gasLayers.colors), uniformTargets(p.uniforms.gasLayers.darkColors),
                uniformTargets(p.uniforms.ring.colors), uniformTargets(p.uniforms.ring.darkColors),
            ], seed, (index, visible) => {
                if (index === 0) p.uniforms.ring.occludesPlanet.value = visible ? 1 : 0
            })
    } },
    { metadata: starMetadata, create: (seed: number) => {
        const p = createStar(seed)
        return runtime(starMetadata, { ...p, paletteForSeed: starPalette }, reseedStar, updateStarTime, setStarCustomTime,
            [uniformTargets(p.uniforms.blobs.colors), uniformTargets(p.uniforms.surface.colors), uniformTargets(p.uniforms.flares.colors)], seed)
    } },
    { metadata: blackHoleMetadata, create: (seed: number) => {
        const p = createBlackHole(seed)
        return runtime(blackHoleMetadata, p, reseedBlackHole, updateBlackHoleTime, setBlackHoleCustomTime,
            [uniformTargets(p.uniforms.core.colors), uniformTargets(p.uniforms.disk.colors)], seed)
    } },
    { metadata: galaxyMetadata, create: (seed: number) => {
        const p = createGalaxy(seed)
        return runtime(galaxyMetadata, p, reseedGalaxy, updateGalaxyTime, setGalaxyCustomTime,
            [arrayTargets(p.uniforms.galaxy.colors.array)], seed)
    } },
    { metadata: pulsarMetadata, create: (seed: number) => {
        const p = createPulsar(seed, holdWhileBuilding)
        return runtime(pulsarMetadata, { ...p, stillOnCustomTime: true }, p.reseed, p.updateTime, p.setCustomTime, [uniformTargets(p.uniforms.colors)], seed)
    } },
    { metadata: legacyAsteroidMetadata, create: (seed: number) => {
        const p = createLegacyAsteroid(seed)
        return runtime(legacyAsteroidMetadata, p, reseedLegacyAsteroid, updateLegacyAsteroidTime, setLegacyAsteroidCustomTime,
            [uniformTargets(p.uniforms.asteroid.colors)], seed)
    } },
] as const

const loopOf = ({ timeK }: { timeK: number }): number => 1 / timeK

/* Live phase per turn of the main motion; each divides 1,000, so the live wrap falls between turns */
const STILL_SPANS: Record<PlanetTypeId, number> = {
    islands: loopOf(PLANETS.islands.layers[1]),
    terranWet: loopOf(PLANETS.terranWet.layers[0]),
    terranDry: loopOf(PLANETS.terranDry.layers[0]),
    evaporite: loopOf(PLANETS.evaporite.layers[0]),
    iceWorld: loopOf(PLANETS.iceWorld.layers[1]),
    lavaWorld: loopOf(PLANETS.lavaWorld.layers[2]),
    noAtmosphere: loopOf(PLANETS.noAtmosphere.layers[1]),
    gasGiant1: loopOf(PLANETS.gasGiant1.layers[1]),
    gasGiant2: loopOf(PLANETS.gasGiant2.layers[0]),
    star: 25,
    blackHole: 25,
    galaxy: 1000 / 89,
    asteroid: 1,
    legacyAsteroid: 1,
    // Seconds
    pulsar: 1,
}

export const stillSpan = (type: PlanetTypeId): number => STILL_SPANS[type]

// Links keep 4 decimals of phase, so every turn starts on a tick
const turnStart = (turn: number, span: number): number => Math.round(turn * span * 1e4) / 1e4

export const stillTurn = (raw: number, span: number): { turn: number, position: number } => {
    // The live view wraps at 1000, so 1000 poses as 0
    const phase = raw % 1000
    let turn = Math.floor(phase / span)
    if (turnStart(turn + 1, span) <= phase) turn += 1
    else if (turnStart(turn, span) > phase) turn -= 1
    const start = turnStart(turn, span)
    return { turn, position: (phase - start) / (turnStart(turn + 1, span) - start) }
}

/* The top end stops a tick short, so it reads back as the same turn */
export const stillPhaseAt = (turn: number, position: number, span: number): number => {
    const start = turnStart(turn, span)
    const end = turnStart(turn + 1, span)
    return Math.min(Math.round((start + position * (end - start)) * 1e4) / 1e4, Math.round(end * 1e4 - 1) / 1e4)
}

export const createPlanet = (name: string, seed: number, knobs: PlanetKnobs = DEFAULT_KNOBS): PlanetRuntime => {
    const factory = PLANET_FACTORIES.find((candidate) => candidate.metadata.name === name)
    if (!factory) throw new Error(`unknown celestial body: ${name}`)
    const planet = factory.create(seed)
    planet.reseed(seed)
    planet.setKnobs(knobs)
    return planet
}
