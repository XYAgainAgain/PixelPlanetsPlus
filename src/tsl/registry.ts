import { Group, Mesh, type Camera, type Material, type Object3D, type Vector4, type WebGPURenderer } from 'three/webgpu'
import { bodyFrameCells, tiltRadians } from '../export/layout'
import { Color } from '../palette'
import { createPaletteController, type PaletteController, type PaletteTarget } from '../paletteSystem'
import {
    ATMOSPHERE_ALPHAS, ATMOSPHERE_BORDERS, atmosphereActive, atmosphereColorsFor, canHaveAtmosphere,
} from './atmosphereSpec'
import { DEFAULT_KNOBS, coverThreshold, shownCover, type LayerTuning, type PlanetKnobs } from './knobs'
import { SPHERE_CENTER_SLOPE, discTurns, layerPhasePerQuad, surfaceX, type UF } from './common'
import { trimDisc } from './discMesh'
import { createAtmosphereLayer, createAtmosphereUniforms, type AtmosphereUniforms } from './layers/atmosphereLayer'
import { canPuff, seededAsh } from './ashSpec'
import { createVentAsh, type AshLayer } from './layers/ventAsh'
import {
    DEFAULT_DITHER, DEFAULT_LOOK, DITHER_MODES, MAX_LIGHTS, defaultLight, writeLightRig,
    type DitherMode, type LightRig, type LightSource, type PlanetLook,
} from './lightRig'
import type { PlanetValues } from './values'
import type { SolidBody } from './rock/body'
import type { RingClock, StarHost } from './ring/common'
import { isDisk, type RingSpec } from './ring/spec'
import { createRingSystem, loadDisks, type RingSystem } from './ring/system'
import type { BuddyPlace } from './star/buddy'
import type { Place } from './star/motion'
import { loadModel } from './star/family'
import { isStarType, type StarTypeId } from './settings'
import { disposeMeshes } from './dispose'
import { loadSystems } from './group/systems'
import type { Pose, System } from './group/system'
import { createAsteroid, asteroidMetadata } from './planets/asteroid'
import { FUNGAL_SPAN } from './planets/fungalSpec'
import { fungalPalette } from './planets/fungalPalette'
import { createEvaporite, reseedEvaporite, setEvaporiteCustomTime, updateEvaporiteTime } from './planets/evaporite'
import { evaporitePalette } from './planets/evaporitePalette'
import { createGalaxy, galaxyMetadata, reseedGalaxy, setGalaxyCustomTime, updateGalaxyTime } from './planets/galaxy'
import { GAS_GIANT_SPAN, createGasGiant, gasGiantMetadata, reseedGasGiant, setGasGiantCustomTime, updateGasGiantTime } from './planets/gasGiant'
import { createLegacyGasGiant, legacyGasGiantMetadata, reseedLegacyGasGiant, setLegacyGasGiantCustomTime, updateLegacyGasGiantTime } from './planets/legacyGasGiant'
import {
    createLegacyRingedGasGiant, legacyRingedGasGiantMetadata, reseedLegacyRingedGasGiant, setLegacyRingedGasGiantCustomTime, updateLegacyRingedGasGiantTime,
} from './planets/legacyRingedGasGiant'
import { createIceWorld, reseedIceWorld, setIceWorldCustomTime, updateIceWorldTime } from './planets/iceWorld'
import { createIslands, reseedIslands, setIslandsCustomTime, updateIslandsTime } from './planets/islands'
import { createLavaWorld, reseedLavaWorld, setLavaWorldCustomTime, updateLavaWorldTime } from './planets/lavaWorld'
import { createLegacyAsteroid, legacyAsteroidMetadata, reseedLegacyAsteroid, setLegacyAsteroidCustomTime, updateLegacyAsteroidTime } from './planets/legacyAsteroid'
import { createNoAtmosphere, reseedNoAtmosphere, setNoAtmosphereCustomTime, updateNoAtmosphereTime } from './planets/noAtmosphere'
import {
    createLegacyStar, legacyStarMetadata, legacyStarPalette, reseedLegacyStar, setLegacyStarCustomTime, updateLegacyStarTime,
} from './planets/legacyStar'
import { createTerranDry, terranDryMetadata, reseedTerranDry, setTerranDryCustomTime, updateTerranDryTime } from './planets/terranDry'
import { createTerranWet, terranWetMetadata, reseedTerranWet, setTerranWetCustomTime, updateTerranWetTime } from './planets/terranWet'
import { PLANETS, type PlanetTypeId } from './values'

export interface QuadPoint {
    readonly x: number
    readonly y: number
}

/* Degrees */
export interface Tilted {
    readonly tilt: number
    readonly tip: number
}

interface NumberUniform {
    value: number
}

export interface PlanetLights {
    get: () => readonly LightSource[]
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
    /* One unit of phase is one loop of every layer; the rings' motion spans `loops` of them. */
    setExportPhase: (phase: number, loops?: number) => void
    /* Live-view phase units */
    setStillPhase: (phase: number) => void
    setDither: (mode: DitherMode) => void
    setLook: (look: PlanetLook) => void
    /* settled: false mid-drag, so crossing a default does not recompile shaders */
    setKnobs: (knobs: PlanetKnobs, settled?: boolean) => void
    /* Knob units: seeded to 2 decimals, or pinned; null without a Cover knob */
    cover: () => number | null
    hasRing: boolean
    /* Keeps the surface under a pointer moving between two quad uvs */
    dragPhase: (from: QuadPoint, to: QuadPoint) => number
    phasePerQuad: () => number
    turnsAsDisc: boolean
    // Phase per second at Rotation 0.1
    readonly phaseRate: number
    /* Phase per second for a type that ignores Rotation; runs on under a drag */
    phasePerSecond?: () => number
    /* For what runs one way whatever the Rotation: whether the phase falls, and a phase to move it alone. Stills and exports pass 0. */
    pulse?: (falls: boolean, drift: number) => void
    /* `step` runs once a live frame, with pulsar/trail.ts's terms; `reset` drops a trail that no release will end */
    trail?: { readonly step: (dt: number, pace: number, hand: boolean, settled: boolean) => void, readonly reset: () => void }
    /* A drag turns its Pivot, and the phase runs on */
    byPivot?: boolean
    /* Phase of one turn about the spin axis (Pivot degrees on a star or with byPivot); absent on a body that turns in the picture plane */
    phasePerTurn?: () => number
    /* `spin` is the trackball's turn about the axis in degrees. Present with phasePerTurn. */
    spinPhase?: (from: QuadPoint, to: QuadPoint, before: Tilted, after: Tilted, spin: number) => number
    setLayerVisible: (index: number, visible: boolean) => void
    palette: PaletteController
    ashLayer: () => { readonly name: string, readonly colors: readonly string[], readonly visible: boolean } | null
    /* Grows with every picture change except pixels, rotation, or time */
    revision: () => number
    // Turns in 3D under a drag, where dragPhase and phasePerQuad don't apply
    solid?: SolidBody
    star?: StarLive
    /* Runs before each render into a side×side target, once time, tilt, and pixels are set; no timing means a still */
    prepareFrame?: (renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, live?: boolean, windowCells?: number) => void
    depthBuffer: () => boolean
    ring?: RingSystem
    knobs: () => PlanetKnobs
    seed: () => number
    /* Frees GPU resources once no shader build holds them */
    dispose: () => void
}

export interface StarLive {
    size: () => number
    /* On top of the page's phase and Pivot; a new object each time a changed loop moves it. Its spin runs against the slider's. */
    place: () => Place
    /* The rings' live clocks where the star's phase is 0 */
    ringClock: () => RingClock
    setRingClock: (clock?: RingClock) => void
    /* null erupts where the star is active; a place off the star does nothing. In a group, `id` picks the star where `at` is null. */
    erupt: (at: QuadPoint | null, id?: string) => void
    /* Call before each updateTime. `pace` is how fast a hand or coast moves the surface: star radii a second, y down. */
    advance: (seconds: number, pace: readonly [number, number]) => void
    /* Art pixels a side, with room for clicked eruptions and the scale buddy. `pixels` is for a group, which can draw at fewer than its Pixels. */
    frameCells: (pixels?: number) => number
    buddy: () => BuddyPlace | null
    /* With each star's place, for a link */
    saved?: () => System
    /* Each with its clock's place, for a link */
    savedRings?: () => readonly RingSpec[]
    /* For a group's export passes: one ring by its place in the list, null for none, or undefined for all */
    showRings?: (only: number | null | undefined) => void
    stars?: GroupStars
    /* Takes the art pixels that fit across a group's widest star on the screen, and gives the Pixels it draws at */
    fit?: (most: number) => number
    /* A group's stage calls it before it looks for unbuilt shaders. Extras that aren't `ready` stay hidden, so they never hold a picture back. */
    arrange?: (ready?: (mesh: Mesh) => boolean) => void
    /* Hidden meshes that a group can still show, to build behind its first picture */
    hidden?: () => readonly Mesh[]
}

export interface GroupStars {
    /* The front star at a place, or else one within `slack` widths of it */
    at: (point: QuadPoint, slack: number) => string | null
    /* null for the first star, whose colors are the planet's palette */
    palette: (id: string) => PaletteController | null
    /* Whole turns in a loop, or null while its partner locks it */
    turns: (id: string) => number | null
    /* As drawn. `yields` runs from 0 to 1, where its partner holds its Tilt and Tip. */
    pose: (id: string) => Tilted & { readonly yields: number }
    /* What the next drag turns; null for the whole orbit */
    hold: (id: string | null) => void
    /* Shows the held star in a pose that its knobs don't hold yet; null goes back to the knobs */
    turn: (pose: Pose | null) => void
    /* Where it was last drawn: widths from the picture's middle, y down */
    spot: (id: string) => { readonly x: number, readonly y: number, readonly radius: number } | null
}

/* One phase unit plays in loopSeconds */
export interface FrameTiming {
    readonly loopSeconds: number
    readonly frameSeconds: number
}

interface CommonUniforms {
    // A uniform wherever there is a rig
    pixels: NumberUniform
    rotation: NumberUniform
    rig?: LightRig
    ditherMode?: NumberUniform
    tuning: LayerTuning
}

interface CreatedPlanet<U> {
    uniforms: U
    createAsh?: (seed: number) => AshLayer
    // Stands in for the shared atmosphere, and brings its render order
    createAir?: (uniforms: AtmosphereUniforms) => Object3D
    buildLayers: () => Object3D[]
    // See extraPasses in export/contract.ts
    extras?: readonly Object3D[]
    // forSeed returns a threshold: 1 − cover
    cover?: { uniform: NumberUniform, forSeed: (seed: number) => number }
    aimRing?: (knobs: PlanetKnobs) => void
    ringDepth?: UF
    pulse?: PlanetRuntime['pulse']
    trail?: PlanetRuntime['trail']
    onKnobs?: (knobs: PlanetKnobs) => void
    paletteForSeed?: (seed: number) => Color[]
    onLights?: (lights: readonly LightSource[]) => void
    phasePerQuad?: () => number
    // Turns in the picture plane, one turn per phase unit
    turns?: boolean
    phasePerTurn?: () => number
    // A getter where the knobs change it
    readonly phaseRate?: number
    byPivot?: boolean
    phasePerSecond?: () => number
    solid?: SolidBody
    star?: StarLive
    dragPhase?: (from: QuadPoint, to: QuadPoint) => number
    // A true 3D turn, where the trackball's spin is the phase
    spinsRigid?: boolean
    prepareFrame?: PlanetRuntime['prepareFrame']
    // Grows when the picture changes for a reason no setter sees
    revision?: () => number
    // Runs before the meshes to free are listed: nothing may join them later
    close?: () => void
    dispose?: () => void
    settle?: () => void
    ringStar?: StarHost
    ringless?: boolean
    // A group draws its rings itself, but they keep the page's two clocks
    rings?: Pick<RingSystem, 'setLiveTime' | 'setLoopPhase'>
    // Custom time takes live units and skips live-only extras
    stillOnCustomTime?: boolean
}

const meshesOf = (layer: Object3D): Mesh[] => {
    const meshes: Mesh[] = []
    layer.traverse((object) => { if (object instanceof Mesh) meshes.push(object) })
    return meshes
}

// For bodies with no surface to follow the pointer
const STILL_PHASE_PER_QUAD = layerPhasePerQuad(PLANETS.islands.layers[1])

// 4 decimals, as links carry
export const standingLight = (metadata: PlanetValues): LightSource => {
    const [x, y] = metadata.layers[0]!.lightOrigin ?? [0.5, 0.5]
    const local = (value: number): number => Math.round((value - 0.5) * 1e4) / 1e4
    return defaultLight([local(x), local(y)])
}

const turnPhase = (from: QuadPoint, to: QuadPoint): number => discTurns(from, to)

const builds = new WeakMap<Mesh, Promise<unknown>>()

const typeOf = (metadata: PlanetValues): PlanetTypeId =>
    (Object.keys(PLANETS) as PlanetTypeId[]).find((type) => PLANETS[type] === metadata)!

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

/* `pivot` is a share of each layer's loop, 0–1 */
type Clock<U> = (uniforms: U, time: number, pivot: number) => void

const runtime = <U extends CommonUniforms>(
    metadata: PlanetValues,
    created: CreatedPlanet<U>,
    reseed: (uniforms: U, seed: number) => void,
    updateTime: Clock<U>,
    setExportPhase: Clock<U>,
    paletteGroups: readonly (readonly PaletteTarget[])[],
    rootSeed: number,
    onLayerVisibilityChange: (index: number, visible: boolean) => void = () => {},
): PlanetRuntime => {
    let revision = 0
    const revises = <A extends unknown[]>(change: (...args: A) => void) => (...args: A): void => {
        revision += 1
        change(...args)
    }
    const type = typeOf(metadata)
    const { rig, ditherMode } = created.uniforms
    const atmosphereUniforms = canHaveAtmosphere(type) && rig ? (() => {
        const surface = (created.paletteForSeed?.(rootSeed) ?? paletteGroups.flat().map((target) => target.read()))
            .map((color) => color.toHex())
        return createAtmosphereUniforms(
            { pixels: created.uniforms.pixels as UF, rig },
            ATMOSPHERE_BORDERS[type],
            atmosphereColorsFor(type, surface),
        )
    })() : null
    const allPaletteGroups = atmosphereUniforms
        ? [...paletteGroups, uniformTargets(atmosphereUniforms.colors)]
        : paletteGroups
    const paletteForSeed = created.paletteForSeed && atmosphereUniforms
        ? (seed: number): Color[] => {
            const surface = created.paletteForSeed!(seed)
            return [
                ...surface,
                ...atmosphereColorsFor(type, surface.map((color) => color.toHex())).map((hex, index) => {
                    const { r, g, b } = Color.fromHex(hex)
                    return new Color(r, g, b, ATMOSPHERE_ALPHAS[index]!)
                }),
            ]
        }
        : created.paletteForSeed
    const surfaceSlotCount = paletteGroups.reduce((sum, group) => sum + group.length, 0)
    let ash: AshLayer | null = null
    const palette = createPaletteController(
        metadata.name, rootSeed,
        allPaletteGroups.map((targets) => targets.map(({ read, write }) => ({
            read,
            write: revises((color) => {
                write(color)
                ash?.recolor()
            }),
        }))),
        paletteForSeed,
        atmosphereUniforms ? surfaceSlotCount : undefined,
    )
    const { cover } = created
    const { tuning } = created.uniforms
    tuning.setSeed(rootSeed)
    const layers = created.buildLayers()
    const meshes = layers.flatMap(meshesOf)
    // Transparent quads share z=0; even orders leave room for the atmosphere
    layers.forEach((layer, index) => { layer.renderOrder = (metadata.layers[index]!.order ?? index) * 2 })
    const group = new Group()
    group.add(...layers, ...created.extras ?? [])
    let atmosphere: Object3D | null = null
    const syncAtmosphere = (on: boolean): void => {
        if (!atmosphereUniforms) return
        if (on && !atmosphere) {
            atmosphere = created.createAir?.(atmosphereUniforms) ?? createAtmosphereLayer(atmosphereUniforms)
            atmosphere.name = 'Atmosphere'
            if (!created.createAir) atmosphere.renderOrder = type === 'legacyRingedGasGiant' ? 1 : layers.length * 2
            group.add(atmosphere)
        } else if (!on && atmosphere) {
            const outgoing = meshesOf(atmosphere)
            atmosphere.removeFromParent()
            atmosphere = null
            afterBuilds(outgoing, () => {
                for (const { geometry, material } of outgoing) {
                    geometry.dispose()
                    ;(material as Material).dispose()
                }
            })
        }
    }
    let currentSeed = rootSeed
    let pinnedCover: number | null = null
    let knobsSet = DEFAULT_KNOBS
    let ashBase = seededAsh(type, rootSeed)
    const syncAsh = (stale = false): void => {
        if (!created.createAsh) return
        const settings = { ...ashBase, ...knobsSet.ash }
        const on = settings.on && canPuff(type, currentSeed, knobsSet)
        if (ash && (!on || stale)) {
            const { object, dispose } = ash
            ash = null
            object.removeFromParent()
            afterBuilds(meshesOf(object), dispose)
        }
        if (!on) return
        if (!ash) {
            ash = created.createAsh(currentSeed)
            group.add(ash.object)
        }
        ash.set(settings)
        ash.update(knobsSet.tip)
    }
    const ring = metadata.ringHost && !created.ringless ? createRingSystem({
        rig, star: created.ringStar, depth: created.ringDepth,
        span: stillSpan(type),
        pixels: () => created.uniforms.pixels.value,
        rotation: () => created.uniforms.rotation.value,
        frameCells: () => bodyFrameCells(metadata, created.uniforms.pixels.value, knobsSet, currentSeed),
        afterBuilds,
        hold: holdWhileBuilding,
        tip: () => knobsSet.tip,
    }) : undefined
    if (ring) {
        // After every layer, so its globe overwrites their depth.
        ring.object.renderOrder = layers.length * 2 + 1000
        group.add(ring.object)
    }
    const timed = created.rings ?? ring
    const pivot = (): number => knobsSet.pivot % 360 / 360
    let lights: readonly LightSource[] = [standingLight(metadata)]
    let look = DEFAULT_LOOK
    let dither = DEFAULT_DITHER
    const applyLighting = (): void => {
        if (rig) writeLightRig(rig, lights, look, dither)
        ring?.setLighting(lights, look, dither)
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
                for (const mesh of [...meshes, ...(created.extras ?? []).flatMap(meshesOf)]) trimDisc(mesh, pixels, afterBuilds)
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
            const stale = tuning.setSeed(seed)
            if (stale) rebuild()
            palette.setSeed(seed)
            currentSeed = seed
            ashBase = seededAsh(type, seed)
            ash?.reseed(seed)
            if (ash) syncAsh(stale)
            applyCover()
            created.settle?.()
        }),
        updateTime: (time) => {
            updateTime(created.uniforms, time, pivot())
            ash?.update(knobsSet.tip)
            timed?.setLiveTime(time)
        },
        setExportPhase: (phase, loops = 1) => {
            setExportPhase(created.uniforms, loops > 1 || ash?.object.visible ? phase - Math.floor(phase) : phase, pivot())
            ash?.update(knobsSet.tip)
            timed?.setLoopPhase(phase, loops)
        },
        setStillPhase: (phase) => {
            (created.stillOnCustomTime ? setExportPhase : updateTime)(created.uniforms, phase, pivot())
            ash?.update(knobsSet.tip)
            // A ring has no live-only extras, so a still always takes the live clock.
            timed?.setLiveTime(phase)
        },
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
            // First, since a seeded Cover may depend on what the knobs chose
            created.onKnobs?.(knobs)
            applyCover()
            created.aimRing?.(knobs)
            const stale = tuning.set(knobs, settled)
            created.settle?.()
            syncAtmosphere(atmosphereActive(type, knobs))
            syncAsh(stale)
            ring?.set(knobs.rings ?? [])
            if (stale) rebuild()
        }),
        cover: () => cover ? pinnedCover ?? shownCover(cover.forSeed(currentSeed)) : null,
        hasRing: created.aimRing !== undefined,
        dragPhase: (from, to) => {
            if (created.dragPhase) return created.dragPhase(from, to)
            if (created.turns) return turnPhase(from, to)
            if (!created.phasePerQuad) return (to.x - from.x) * STILL_PHASE_PER_QUAD
            const tilt = created.uniforms.rotation.value
            return ((to.x - from.x) * Math.cos(tilt) - (to.y - from.y) * Math.sin(tilt)) * created.phasePerQuad()
        },
        // A turning body's rim travels π quad widths per turn.
        phasePerQuad: () => created.turns ? 1 / Math.PI : created.phasePerQuad?.() ?? STILL_PHASE_PER_QUAD,
        turnsAsDisc: created.turns === true || (created.dragPhase !== undefined && !created.spinsRigid),
        get phaseRate() { return created.phaseRate ?? 1 },
        ...(created.byPivot && { byPivot: true }),
        ...(created.phasePerSecond && { phasePerSecond: created.phasePerSecond }),
        ...(created.pulse && { pulse: created.pulse }),
        ...(created.trail && { trail: created.trail }),
        ...(!created.turns && {
            phasePerTurn: created.phasePerTurn ?? (() => stillSpan(typeOf(metadata))),
            spinPhase: (from: QuadPoint, to: QuadPoint, before: Tilted, after: Tilted, spin: number) => {
                // A rising phase slides the front left, so a rightward spin lowers it
                if (created.spinsRigid) return -spin / 360 * (created.phasePerTurn?.() ?? stillSpan(typeOf(metadata)))
                if (created.dragPhase) return created.dragPhase(from, to)
                const at = (point: QuadPoint, pose: Tilted) => surfaceX(point, tiltRadians(pose.tilt), pose.tip * Math.PI / 180)
                return (at(to, after) - at(from, before)) / SPHERE_CENTER_SLOPE * (created.phasePerQuad?.() ?? STILL_PHASE_PER_QUAD)
            },
        }),
        setLayerVisible: revises((index: number, visible: boolean) => {
            const { node, follows } = metadata.layers[index]!
            if (follows !== undefined) return
            metadata.layers.forEach((layer, other) => {
                if (other !== index && layer.follows !== node) return
                group.children[other]!.visible = visible
                onLayerVisibilityChange(other, visible)
            })
        }),
        palette,
        ashLayer: () => ash && { name: ash.object.name, colors: ash.colors, visible: ash.object.visible },
        revision: () => revision + (created.solid?.revision() ?? 0) + (created.revision?.() ?? 0) + (ring?.revision() ?? 0),
        ...(created.solid && { solid: created.solid }),
        ...(created.star && { star: created.star }),
        ...((created.prepareFrame || ring) && {
            prepareFrame: (renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, live = false, windowCells?: number) => {
                created.prepareFrame?.(renderer, camera, side, timing, live, windowCells)
                ring?.prepareFrame(renderer, camera, side, live, windowCells)
            },
        }),
        depthBuffer: () => metadata.solid === true || metadata.depthBuffer === true || ring?.present() === true,
        ...(ring && { ring }),
        knobs: () => knobsSet,
        seed: () => currentSeed,
        dispose: () => {
            created.close?.()
            group.removeFromParent()
            // Covers meshes a type adds after it is made; the ring disposes itself
            const own = new Set([...meshes, ...group.children.filter((child) => child !== ring?.object).flatMap(meshesOf)])
            afterBuilds([...own, ...(ring ? meshesOf(ring.object) : [])], () => {
                disposeMeshes(own)
                ring?.dispose()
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

const arrayTargets = (array: readonly unknown[] | null): PaletteTarget[] => vectorTargets(array as readonly Vector4[])

const STAR_CODE = {
    star: () => import('./planets/star').then(({ createStar, createStarScene }) => ({ create: createStar, scene: createStarScene })),
    deadStar: () => import('./planets/deadStar').then(({ createDeadStar, createDeadStarScene }) => ({ create: createDeadStar, scene: createDeadStarScene })),
} satisfies Record<StarTypeId, unknown>
const starMakers: Partial<Record<StarTypeId, Awaited<ReturnType<typeof STAR_CODE[StarTypeId]>>>> = {}
const starsLoading: Partial<Record<StarTypeId, Promise<void>>> = {}
const makerOf = (type: StarTypeId) => {
    const make = starMakers[type]
    if (!make) throw new Error(`loadPlanet comes before a ${type}.`)
    return make
}
const starFactory = (type: StarTypeId) => ({ metadata: PLANETS[type], create: (seed: number) => {
    const p = makerOf(type).create(seed, afterBuilds)
    return runtime(PLANETS[type], { ...p, stillOnCustomTime: true }, p.reseed, p.updateTime, p.setCustomTime, [p.palette], seed)
} })
const loadStar = (type: StarTypeId): Promise<void> | null => starMakers[type] ? null
    // A star's rings can move on to a planet, so the Disk's code comes along.
    : starsLoading[type] ??= Promise.all([STAR_CODE[type](), loadModel(type), loadDisks()]).then(([make]) => { starMakers[type] = make as never }).finally(() => { delete starsLoading[type] })

let groupCode: Pick<typeof import('./group/body') & typeof import('./group/looks'), 'createGroup' | 'loadGas'> | null = null
let groupLoading: Promise<void> | null = null
const loadGroupCode = (): Promise<void> | null => {
    if (groupCode) return null
    groupLoading ??= Promise.all([import('./group/body'), import('./group/looks'), loadSystems()]).then(([{ createGroup }, { loadGas }]) => {
        groupCode = { createGroup, loadGas }
    }).finally(() => { groupLoading = null })
    return groupLoading
}
const loadGroup = (group: System): Promise<void> | null => loadGroupCode()?.then(() => groupCode!.loadGas(group) ?? undefined) ?? groupCode!.loadGas(group)
/* What any group of a type's star needs, before its system is known; null when it is here */
export const loadGroups = (type: StarTypeId): Promise<unknown> | null => {
    const coming = [loadStar(type), loadGroupCode()].filter((each) => each !== null)
    return coming.length ? Promise.all(coming) : null
}
const createStarGroup = (type: StarTypeId, seed: number, group: System): PlanetRuntime => {
    if (!groupCode) throw new Error('loadPlanet comes before a group of stars.')
    const p = groupCode.createGroup(type, (each, free, lit) => each === 'star' ? makerOf('star').scene(free, lit) : makerOf('deadStar').scene(free, lit), group, afterBuilds)
    return runtime(PLANETS[type], { ...p, stillOnCustomTime: true }, p.reseed, p.updateTime, p.setCustomTime, [p.palette], seed)
}

type PulsarMaker = typeof import('./planets/pulsar').createPulsar
let makePulsar: PulsarMaker | null = null
let pulsarLoading: Promise<void> | null = null
const loadPulsar = (): Promise<void> | null => makePulsar ? null
    : pulsarLoading ??= import('./planets/pulsar').then(({ createPulsar }) => { makePulsar = createPulsar }).finally(() => { pulsarLoading = null })

type HoleMaker = typeof import('./planets/blackHole').createBlackHole
let makeHole: HoleMaker | null = null
let holeLoading: Promise<void> | null = null
const loadBlackHole = (): Promise<void> | null => makeHole ? null
    : holeLoading ??= Promise.all([import('./planets/blackHole'), loadModel('blackHole')]).then(([{ createBlackHole }]) => { makeHole = createBlackHole }).finally(() => { holeLoading = null })
let oldHole: typeof import('./planets/legacyBlackHole') | null = null
const loadOldHole = (): Promise<void> | null => oldHole ? null : import('./planets/legacyBlackHole').then((loaded) => { oldHole = loaded })

type FungalMaker = typeof import('./planets/fungal').createFungal
let makeFungal: FungalMaker | null = null
let fungalLoading: Promise<void> | null = null
const loadFungal = (): Promise<void> | null => makeFungal ? null
    : fungalLoading ??= import('./planets/fungal').then(({ createFungal }) => { makeFungal = createFungal }).finally(() => { fungalLoading = null })

// Menu order
export const PLANET_FACTORIES = [
    { metadata: PLANETS.islands, create: (seed: number) => {
        const p = createIslands(seed)
        return runtime(PLANETS.islands, p, reseedIslands, updateIslandsTime, setIslandsCustomTime, [
                uniformTargets(p.uniforms.water.colors), uniformTargets(p.uniforms.land.colors),
                uniformTargets(p.uniforms.clouds.colors),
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
    { metadata: PLANETS.fungal, create: (seed: number) => {
        if (!makeFungal) throw new Error('loadPlanet comes before a Fungal World.')
        const p = makeFungal(seed)
        return runtime(PLANETS.fungal, { ...p, paletteForSeed: (next) => fungalPalette(next).map(Color.fromHex) }, p.reseed, p.updateTime, p.setCustomTime,
            [vectorTargets(p.colors)], seed, p.wear)
    } },
    { metadata: PLANETS.iceWorld, create: (seed: number) => {
        const p = createIceWorld(seed)
        return runtime(PLANETS.iceWorld, p, reseedIceWorld, updateIceWorldTime, setIceWorldCustomTime,
            [uniformTargets(p.uniforms.land.colors), uniformTargets(p.uniforms.lakes.colors), uniformTargets(p.uniforms.clouds.colors)], seed)
    } },
    { metadata: PLANETS.lavaWorld, create: (seed: number) => {
        const p = createLavaWorld(seed)
        return runtime(PLANETS.lavaWorld, { ...p, createAsh: (next: number) => createVentAsh(p.uniforms, next) }, reseedLavaWorld, updateLavaWorldTime, setLavaWorldCustomTime,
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
    { metadata: gasGiantMetadata, create: (seed: number) => {
        const p = createGasGiant()
        return runtime(gasGiantMetadata, p, reseedGasGiant, updateGasGiantTime, setGasGiantCustomTime, [uniformTargets(p.uniforms.colors)], seed)
    } },
    starFactory('star'),
    starFactory('deadStar'),
    { metadata: PLANETS.blackHole, create: (seed: number) => {
        if (!makeHole) throw new Error('loadPlanet comes before a Black Hole.')
        const p = makeHole(seed)
        // Not spread: phaseRate is a getter
        return runtime(PLANETS.blackHole, p, p.reseed, p.updateTime, p.setCustomTime, [vectorTargets(p.colors)], seed, p.wear)
    } },
    { metadata: galaxyMetadata, create: (seed: number) => {
        const p = createGalaxy(seed)
        return runtime(galaxyMetadata, p, reseedGalaxy, updateGalaxyTime, setGalaxyCustomTime,
            [arrayTargets(p.uniforms.galaxy.colors.array)], seed)
    } },
    { metadata: PLANETS.pulsar, create: (seed: number) => {
        if (!makePulsar) throw new Error('loadPlanet comes before a Pulsar.')
        const p = makePulsar(seed, holdWhileBuilding)
        return runtime(PLANETS.pulsar, { ...p, stillOnCustomTime: true }, p.reseed, p.updateTime, p.setCustomTime, [uniformTargets(p.uniforms.colors)], seed)
    } },
    { metadata: legacyGasGiantMetadata, create: (seed: number) => {
        const p = createLegacyGasGiant(seed)
        return runtime(legacyGasGiantMetadata, p, reseedLegacyGasGiant, updateLegacyGasGiantTime, setLegacyGasGiantCustomTime,
            [uniformTargets(p.uniforms.cloud.colors), uniformTargets(p.uniforms.cloud2.colors)], seed)
    } },
    { metadata: legacyRingedGasGiantMetadata, create: (seed: number) => {
        const p = createLegacyRingedGasGiant(seed)
        return runtime(legacyRingedGasGiantMetadata, p, reseedLegacyRingedGasGiant, updateLegacyRingedGasGiantTime, setLegacyRingedGasGiantCustomTime, [
                uniformTargets(p.uniforms.gasLayers.colors), uniformTargets(p.uniforms.gasLayers.darkColors),
                uniformTargets(p.uniforms.ring.colors), uniformTargets(p.uniforms.ring.darkColors),
            ], seed, (index, visible) => {
                if (index === 0) p.uniforms.ring.occludesPlanet.value = visible ? 1 : 0
            })
    } },
    { metadata: legacyAsteroidMetadata, create: (seed: number) => {
        const p = createLegacyAsteroid(seed)
        return runtime(legacyAsteroidMetadata, p, reseedLegacyAsteroid, updateLegacyAsteroidTime, setLegacyAsteroidCustomTime,
            [uniformTargets(p.uniforms.asteroid.colors)], seed)
    } },
    { metadata: legacyStarMetadata, create: (seed: number) => {
        const p = createLegacyStar(seed)
        return runtime(legacyStarMetadata, { ...p, paletteForSeed: legacyStarPalette }, reseedLegacyStar, updateLegacyStarTime, setLegacyStarCustomTime,
            [uniformTargets(p.uniforms.blobs.colors), uniformTargets(p.uniforms.surface.colors), uniformTargets(p.uniforms.flares.colors)], seed)
    } },
    { metadata: PLANETS.legacyBlackHole, create: (seed: number) => {
        if (!oldHole) throw new Error('loadPlanet comes before a Legacy Black Hole.')
        const p = oldHole.createLegacyBlackHole(seed)
        return runtime(PLANETS.legacyBlackHole, p, oldHole.reseedLegacyBlackHole, oldHole.updateLegacyBlackHoleTime, oldHole.setLegacyBlackHoleCustomTime,
            [uniformTargets(p.uniforms.core.colors), uniformTargets(p.uniforms.disk.colors)], seed)
    } },
] as const

const loopOf = ({ timeK }: { timeK: number }): number => 1 / timeK

/* Live phase per turn of the main motion; each divides 1,000, so the live wrap falls between turns */
const STILL_SPANS: Record<PlanetTypeId, number> = {
    islands: loopOf(PLANETS.islands.layers[1]),
    terranWet: loopOf(PLANETS.terranWet.layers[0]),
    terranDry: loopOf(PLANETS.terranDry.layers[0]),
    evaporite: loopOf(PLANETS.evaporite.layers[0]),
    fungal: FUNGAL_SPAN,
    iceWorld: loopOf(PLANETS.iceWorld.layers[1]),
    lavaWorld: loopOf(PLANETS.lavaWorld.layers[2]),
    noAtmosphere: loopOf(PLANETS.noAtmosphere.layers[1]),
    gasGiant1: GAS_GIANT_SPAN,
    legacyGasGiant: loopOf(PLANETS.legacyGasGiant.layers[1]),
    legacyRingedGasGiant: loopOf(PLANETS.legacyRingedGasGiant.layers[0]),
    legacyStar: 25,
    star: 1,
    deadStar: 1,
    blackHole: 1,
    legacyBlackHole: 25,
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

/* null when the planet can be made at once */
export const loadPlanet = (type: PlanetTypeId, rings: readonly RingSpec[] = [], group?: System): Promise<void> | null => {
    if (!isStarType(type)) {
        const disks = rings.some((ring) => ring.on && isDisk(ring)) ? loadDisks() : null
        const body = type === 'fungal' ? loadFungal() : type === 'pulsar' ? loadPulsar() : type === 'blackHole' ? loadBlackHole() : type === 'legacyBlackHole' ? loadOldHole() : null
        return disks && body ? Promise.all([disks, body]).then(() => {}) : disks ?? body
    }
    if (!group) return loadStar(type)
    const coming = [...new Set(group.bodies.map((body) => body.type))].map(loadStar).concat(loadGroup(group)).filter((each) => each !== null)
    return coming.length ? Promise.all(coming).then(() => {}) : null
}

export const createPlanet = (name: string, seed: number, knobs: PlanetKnobs = DEFAULT_KNOBS): PlanetRuntime => {
    const factory = PLANET_FACTORIES.find((candidate) => candidate.metadata.name === name)
    if (!factory) throw new Error(`unknown celestial body: ${name}`)
    const type = typeOf(factory.metadata)
    const planet = knobs.group && isStarType(type) ? createStarGroup(type, seed, knobs.group) : factory.create(seed)
    planet.reseed(seed)
    planet.setKnobs(knobs)
    return planet
}
