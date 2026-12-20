import {
    LinearSRGBColorSpace,
    Mesh,
    MeshBasicNodeMaterial,
    NearestFilter,
    NoBlending,
    PerspectiveCamera,
    PlaneGeometry,
    RenderTarget,
    Scene,
    type Camera,
    type Material,
    type WebGPURenderer,
} from 'three/webgpu'
import { texture, uv } from 'three/tsl'
import { bodyFrameCells, bodyFrameExtent, liveFramingScale } from './export/layout'
import { buildFailed, lossWait } from './gpu'
import { holdWhileBuilding, type PlanetRuntime } from './tsl/registry'
import type { PlanetKnobs } from './tsl/settings'
import type { PlanetValues } from './tsl/values'

export interface PresentedView {
    readonly planet: PlanetRuntime
    readonly baseScale: number
    readonly zoom: number
    readonly aspect: number
}

/* The body renders into a square target at its art grid like an export frame, so live dither matches exported dither. */
export interface LiveView {
    /* Transfers disposal of the planet to the view. */
    show: (planet: PlanetRuntime) => void
    // Mirrors the export runtime's framing; maxSide caps the target side.
    syncBody: (maxSide: number) => void
    /* Scales only the nearest-neighbor blit about the planet's center. */
    setZoom: (zoom: number) => void
    /* Returns false while shaders build. A failed build also keeps the last picture. */
    render: (renderer: WebGPURenderer, redrawTarget?: boolean) => boolean
    /* Rejects when a shader fails or the device is lost. */
    build: (renderer: WebGPURenderer) => Promise<void>
    /* Grows on a finished build, refit, or zoom change, which triggers a redraw. */
    revision: () => number
    /* Grows only when the planet target itself must re-render. */
    bodyRevision: () => number
    /* The planet and blit transform of the frame currently on the canvas. */
    presented: () => PresentedView | null
    /* True from a failed build until a later planet draws */
    failed: () => boolean
    dispose: () => void
}

// Past the cap the frame keeps its extent and just gets fewer texels; the dither falls back to fragment parity.
export const liveTargetSide = (frameCells: number, maxSide: number): number =>
    Math.max(1, Math.min(maxSide, frameCells))


const SLOW_BUILD = 3000

const createTarget = (depthBuffer: boolean): RenderTarget => {
    const target = new RenderTarget(1, 1, {
        depthBuffer,
        stencilBuffer: false,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        generateMipmaps: false,
    })
    target.texture.colorSpace = LinearSRGBColorSpace
    return target
}

interface Picture {
    planet: PlanetRuntime
    target: RenderTarget
    metadata: PlanetValues
    extent: number
    knobs: PlanetKnobs
}

/* Per target, since a pipeline built for one depth setting doesn't draw into the other. */
interface Builds {
    renderer: WebGPURenderer
    ready: WeakSet<Material>
    failed: WeakSet<Material>
    building: Map<Material, Promise<void>>
    // Shared by all callers until something new starts, so per-frame calls add no listeners.
    batch: Promise<void> | null
}

export const createLiveView = (camera: PerspectiveCamera): LiveView => {
    const scene = new Scene()
    const bodyCamera = new PerspectiveCamera(75, 1, 0.1, 100000)
    bodyCamera.position.z = 1
    const cameraHeight = 2 * Math.tan((bodyCamera.fov * Math.PI) / 360)
    const flatTarget = createTarget(false)
    const solidTarget = createTarget(true)
    const targetOf = (shown: PlanetRuntime): RenderTarget => shown.depthBuffer() ? solidTarget : flatTarget

    // Render-target UVs are y-down in three on both backends, and the plane's are y-up, hence the flip.
    const material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false })
    const source = texture(flatTarget.texture, uv().flipY())
    material.fragmentNode = source
    material.blending = NoBlending
    const geometry = new PlaneGeometry(1, 1)
    const quad = new Mesh(geometry, material)
    const blitScene = new Scene()
    blitScene.add(quad)

    let planet: PlanetRuntime | null = null
    let maxTargetSide = 1
    let zoom = 1
    let picture: Picture | null = null
    let shownView: PresentedView | null = null
    let targetRevision = 0
    let zoomRevision = 0
    let builds: { renderer: WebGPURenderer, byTarget: Map<RenderTarget, Builds> } | null = null
    let failureShown = false

    const releasePicturePlanet = (): void => {
        if (picture && picture.planet !== planet) picture.planet.dispose()
    }

    const buildsOf = (renderer: WebGPURenderer): Builds => {
        if (builds?.renderer !== renderer) {
            builds = { renderer, byTarget: new Map() }
            releasePicturePlanet()
            picture = null
            shownView = null
            failureShown = false
        }
        const target = planet ? targetOf(planet) : flatTarget
        let state = builds.byTarget.get(target)
        if (!state) {
            state = { renderer, ready: new WeakSet(), failed: new WeakSet(), building: new Map(), batch: null }
            builds.byTarget.set(target, state)
        }
        return state
    }

    const startBuild = ({ renderer, ready, failed, building }: Builds, mesh: Mesh, view: Camera, home: Scene): void => {
        const layer = mesh.material as Material
        const build = renderer.compileAsync(mesh, view, home).then(() => buildFailed(renderer, layer), (error: unknown) => {
            console.error(error)
            return true
        }).then((broken) => {
            if (broken) console.error('A shader failed to build, so the live view keeps its last picture.')
            building.delete(layer)
            ;(broken ? failed : ready).add(layer)
            targetRevision += 1
        })
        building.set(layer, build)
        holdWhileBuilding(mesh, build)
    }

    const visibleMeshes = (): Mesh[] => {
        const meshes: Mesh[] = []
        scene.traverseVisible((object) => {
            if (object instanceof Mesh) meshes.push(object)
        })
        return meshes
    }
    const unsettledMeshes = ({ ready, failed }: Builds): Mesh[] => visibleMeshes().filter(({ material }) =>
        !ready.has(material as Material) && !failed.has(material as Material))
    const anyFailed = ({ failed }: Builds): boolean =>
        failed.has(material) || visibleMeshes().some((mesh) => failed.has(mesh.material as Material))

    const startBuilds = (state: Builds): Promise<void> => {
        const { renderer, ready, failed, building } = state
        const meshes = unsettledMeshes(state)
        const waiting = meshes.filter((mesh) => !building.has(mesh.material as Material))
        if (planet && waiting.length > 0) {
            const target = targetOf(planet)
            const { depth } = renderer
            scene.updateMatrixWorld()
            renderer.setRenderTarget(target)
            // compileAsync in three r186 reads the renderer's depth setting, so a mismatch builds each pipeline twice.
            renderer.depth = target.depthBuffer
            try {
                // One call per layer; a single call builds them in sequence.
                for (const mesh of waiting) startBuild(state, mesh, bodyCamera, scene)
            } finally {
                // Exports may render while shaders build.
                renderer.setRenderTarget(null)
                renderer.depth = depth
            }
        }
        const firstBlit = !ready.has(material) && !failed.has(material) && !building.has(material)
        if (firstBlit) startBuild(state, quad, camera, blitScene)
        if (waiting.length === 0 && !firstBlit && state.batch) return state.batch
        const slow = window.setTimeout(() => {
            console.warn('Shaders are still building, so the last picture stays up.')
        }, SLOW_BUILD)
        const layers = [...meshes.map((mesh) => mesh.material as Material), material]
        const loss = lossWait(renderer)
        // A batch the view has moved past, to a new renderer or target, settles quietly.
        const current = (): boolean => builds?.renderer === renderer && builds.byTarget.get(planet ? targetOf(planet) : flatTarget) === state
        const batch = Promise.race([Promise.all(layers.map((layer) => building.get(layer))), loss.lost]).then(() => {
            if (current() && anyFailed(state)) throw new Error('A shader failed to build.')
        }, (error: unknown) => {
            if (current()) throw error
        }).finally(() => {
            loss.release()
            window.clearTimeout(slow)
            if (state.batch === batch) state.batch = null
        })
        batch.catch(() => {})
        state.batch = batch
        return batch
    }

    const build = (renderer: WebGPURenderer): Promise<void> => {
        try {
            return startBuilds(buildsOf(renderer))
        } catch (error: unknown) {
            const failedStart = Promise.reject(error instanceof Error ? error : new Error(String(error)))
            failedStart.catch(() => {})
            return failedStart
        }
    }

    const draw = (renderer: WebGPURenderer, shown: PlanetRuntime): void => {
        const target = targetOf(shown)
        const knobs = shown.knobs()
        const side = liveTargetSide(bodyFrameCells(shown.metadata, shown.pixels.value, knobs), maxTargetSide)
        const extent = bodyFrameExtent(shown.metadata, shown.pixels.value, knobs)
        // A pulsar's frame follows its knobs, so it is fitted on every draw.
        shown.group.scale.setScalar(cameraHeight / extent)
        target.setSize(side, side)
        shown.prepareFrame?.(renderer, bodyCamera, side, undefined, true)
        renderer.setClearColor(0x000000, 0)
        renderer.setRenderTarget(target)
        try {
            renderer.render(scene, bodyCamera)
        } finally {
            renderer.setRenderTarget(null)
        }
        if (picture && picture.target !== target) picture.target.dispose()
        releasePicturePlanet()
        picture = { planet: shown, target, metadata: shown.metadata, extent, knobs }
        failureShown = false
    }

    const fitBody = (): void => {
        planet?.group.scale.setScalar(cameraHeight / bodyFrameExtent(planet.metadata, planet.pixels.value, planet.knobs()))
        targetRevision += 1
    }

    return {
        show: (next) => {
            planet?.group.removeFromParent()
            // Keep the displayed planet's pipelines cached while the replacement builds.
            if (planet && planet !== next && planet !== picture?.planet) planet.dispose()
            planet = next
            scene.add(next.group)
            fitBody()
        },
        syncBody: (maxSide) => {
            maxTargetSide = maxSide
            fitBody()
        },
        setZoom: (next) => {
            if (!(Number.isFinite(next) && next > 0) || next === zoom) return
            zoom = next
            zoomRevision += 1
        },
        render: (renderer, redrawTarget = true) => {
            const state = buildsOf(renderer)
            const settled = (state.ready.has(material) || state.failed.has(material)) && unsettledMeshes(state).length === 0
            const ready = settled && !anyFailed(state)
            // startBuild logs each failure, and the batch already has a catch.
            if (!settled) void build(renderer)
            else if (ready && planet && (redrawTarget || !picture)) draw(renderer, planet)
            else if (!ready) failureShown = true
            // A resize clears the canvas, so the last picture is re-blitted while shaders build.
            if (picture) {
                const baseScale = liveFramingScale(picture.metadata, camera.aspect, picture.knobs)
                source.value = picture.target.texture
                quad.scale.setScalar(picture.extent * baseScale * zoom)
                renderer.setClearColor(0x000000, 0)
                // Null across the blit: a throwing one must leave hit tests on neither a disposed planet nor an unseen one.
                shownView = null
                renderer.render(blitScene, camera)
                shownView = { planet: picture.planet, baseScale, zoom, aspect: camera.aspect }
            }
            return settled
        },
        build,
        revision: () => targetRevision + zoomRevision,
        bodyRevision: () => targetRevision,
        presented: () => shownView,
        failed: () => failureShown,
        dispose: () => {
            releasePicturePlanet()
            planet?.dispose()
            picture = null
            planet = null
            shownView = null
            flatTarget.dispose()
            solidTarget.dispose()
            material.dispose()
            geometry.dispose()
        },
    }
}
