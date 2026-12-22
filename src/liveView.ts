import {
    LinearMipmapLinearFilter,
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
import { Fn, If, dFdx, dFdy, int, max, mix, screenSize, select, texture, uniform, uv, vec2, vec4 } from 'three/tsl'
import { CHROMATIC_ABERRATION_FRACTION } from './export/effects'
import { STAGE_HEIGHT, bodyFrameCells, bodyFrameExtent, liveFramingScale } from './export/layout'
import { buildFailed, lossWait } from './gpu'
import { chooseLiveWindow, chooseScreenWindow, coveredZoom, visibleCellsAtUnitZoom, type LiveWindow } from './liveWindow'
import { holdWhileBuilding, type PlanetRuntime } from './tsl/registry'
import type { PlanetKnobs } from './tsl/settings'
import type { PlanetValues } from './tsl/values'

export interface PresentedView {
    readonly planet: PlanetRuntime
    readonly baseScale: number
    readonly zoom: number
    readonly aspect: number
}

export interface LiveView {
    /* Transfers disposal of the planet to the view. */
    show: (planet: PlanetRuntime) => void
    syncBody: (maxSide: number, bufferWidth: number, bufferHeight: number, textureLimit: number) => void
    setZoom: (zoom: number, destination: number, resting: boolean) => void
    setAberration: (on: boolean) => void
    /* Returns false while shaders build. A failed build also keeps the last picture. */
    render: (renderer: WebGPURenderer, redrawTarget?: boolean) => boolean
    /* Rejects when a shader fails or the device is lost. */
    build: (renderer: WebGPURenderer) => Promise<void>
    /* Pass `layer` to build a material the mesh doesn't wear yet. */
    warm: (renderer: WebGPURenderer, mesh: Mesh, depthBuffer: boolean, layer?: Material) => Promise<void> | null
    /* Grows when a change inside the view calls for a redraw. */
    revision: () => number
    /* Grows only when the planet target itself must re-render. */
    bodyRevision: () => number
    /* The planet and blit transform of the frame currently on the canvas. */
    presented: () => PresentedView | null
    /* True from a failed build until a later planet draws */
    failed: () => boolean
    dispose: () => void
}

const SLOW_BUILD = 3000
const SNAP_EPSILON = 0.000001

const createTarget = (depthBuffer: boolean): RenderTarget => {
    const target = new RenderTarget(1, 1, {
        depthBuffer,
        stencilBuffer: false,
        minFilter: LinearMipmapLinearFilter,
        magFilter: NearestFilter,
        generateMipmaps: true,
    })
    target.texture.colorSpace = LinearSRGBColorSpace
    return target
}

interface Picture extends LiveWindow {
    planet: PlanetRuntime
    target: RenderTarget
    metadata: PlanetValues
    extent: number
    pixels: number
    cap: number
    knobs: PlanetKnobs
}

const sameWindow = (a: LiveWindow, b: LiveWindow | null): boolean =>
    b !== null && a.frameCells === b.frameCells && a.windowCells === b.windowCells && a.side === b.side && a.screenResolution === b.screenResolution

/* Per target, since a pipeline built for one depth setting doesn't draw into the other. */
interface Builds {
    renderer: WebGPURenderer
    ready: WeakSet<Material>
    failed: WeakSet<Material>
    attempted: WeakSet<Material>
    building: Map<Material, Promise<void>>
    // Shared by all callers until something new starts, so per-frame calls add no listeners.
    batch: Promise<void> | null
}

export const createLiveView = (camera: PerspectiveCamera, retire = (old: PlanetRuntime) => old.dispose()): LiveView => {
    const scene = new Scene()
    const bodyCamera = new PerspectiveCamera(75, 1, 0.1, 100000)
    bodyCamera.position.z = 1
    const cameraHeight = 2 * Math.tan((bodyCamera.fov * Math.PI) / 360)
    const flatTarget = createTarget(false)
    const solidTarget = createTarget(true)
    const targetOf = (shown: PlanetRuntime): RenderTarget => shown.depthBuffer() ? solidTarget : flatTarget

    const material = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false })
    // The render-target orientation requires the plane's Y flip on both backends.
    const blitUv = uv().flipY()
    const source = texture(flatTarget.texture, blitUv)
    const stageFraction = uniform(0)
    const targetSide = uniform(1)
    const zoomResting = uniform(1)
    // In blit UV; 0 keeps red and blue on green.
    const channelShift = uniform(0)
    material.fragmentNode = Fn(() => {
        const dx = dFdx(blitUv).toVar()
        const dy = dFdy(blitUv).toVar()
        const footprint = dx.abs().add(dy.abs()).mul(targetSide).max(0.000001).toVar()
        // Match zoom snapping against buffer height, without relying on interpolated derivatives.
        const scale = stageFraction.mul(screenSize.y).div(targetSide).toVar()
        const wholeScale = scale.round().toVar()
        const snapped = zoomResting.greaterThan(0.5).and(wholeScale.greaterThanEqual(1)).and(scale.sub(wholeScale).abs().lessThan(scale.mul(SNAP_EPSILON)))
        const picked = (shift: number) => {
            const at = blitUv.add(vec2(channelShift.mul(shift), 0)).toVar()
            const color = vec4().toVar()
            If(snapped.or(footprint.x.max(footprint.y).greaterThan(1)), () => {
                // Zero gradients force native nearest at snapped scales, including half-pixel alignment.
                color.assign(source.sample(at).grad(select(snapped, vec2(0), dx), select(snapped, vec2(0), dy)))
            }).Else(() => {
                // A ramp one device pixel wide around each texel edge leaves solid texel interiors.
                const texel = at.mul(targetSide).toVar()
                const edge = texel.add(0.5).floor().toVar()
                const weight = texel.sub(edge).div(footprint).add(0.5).clamp(0, 1).toVar()
                const first = edge.sub(0.5).toVar()
                const tap = (x: number, y: number) => source.sample(first.add(vec2(x, y)).div(targetSide)).level(int(0))
                const top = mix(tap(0, 0), tap(1, 0), weight.x)
                const bottom = mix(tap(0, 1), tap(1, 1), weight.x)
                color.assign(mix(top, bottom, weight.y))
            })
            return color
        }

        const color = picked(0)
        If(channelShift.greaterThan(0), () => {
            const red = picked(1)
            const blue = picked(-1)
            // Premultiplied color can't exceed its alpha.
            color.assign(vec4(red.r, color.g, blue.b, max(color.a, red.a, blue.a)))
        })
        return color
    })()
    material.blending = NoBlending
    const geometry = new PlaneGeometry(1, 1)
    const quad = new Mesh(geometry, material)
    const blitScene = new Scene()
    blitScene.add(quad)

    let planet: PlanetRuntime | null = null
    let maxTargetSide = 1
    let bufferWidth = 0
    let bufferHeight = 0
    let screenCap = 0
    let zoom = 1
    let destination = 1
    let resting = true
    let aberration = false
    // Skip duplicate revision bumps while a picture is waiting to draw.
    let requestedWindow: LiveWindow | null = null
    let wasScreenResolution = false
    let picture: Picture | null = null
    let shownView: PresentedView | null = null
    let targetRevision = 0
    let zoomRevision = 0
    let builds: { renderer: WebGPURenderer, byTarget: Map<RenderTarget, Builds> } | null = null
    let failureShown = false

    const releasePicturePlanet = (): void => {
        if (picture && picture.planet !== planet) picture.planet.dispose()
    }

    const buildsOf = (renderer: WebGPURenderer, target = planet ? targetOf(planet) : flatTarget): Builds => {
        if (builds?.renderer !== renderer) {
            builds = { renderer, byTarget: new Map() }
            releasePicturePlanet()
            picture = null
            shownView = null
            failureShown = false
        }
        let state = builds.byTarget.get(target)
        if (!state) {
            state = { renderer, ready: new WeakSet(), failed: new WeakSet(), attempted: new WeakSet(), building: new Map(), batch: null }
            builds.byTarget.set(target, state)
        }
        return state
    }

    const startBuild = ({ renderer, ready, failed, building }: Builds, mesh: Mesh, view: Camera, home: Scene, warming = false): Promise<void> => {
        const layer = mesh.material as Material
        const build = renderer.compileAsync(mesh, view, home).then(() => buildFailed(renderer, layer), (error: unknown) => {
            if (!warming) console.error(error)
            return true
        }).then((broken) => {
            building.delete(layer)
            // Give a failed speculative build a foreground attempt.
            if (broken && warming) return
            if (broken) console.error('A shader failed to build, so the live view keeps its last picture.')
            ;(broken ? failed : ready).add(layer)
            targetRevision += 1
        })
        building.set(layer, build)
        holdWhileBuilding(mesh, build)
        return build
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

    const windowFor = (shown: PlanetRuntime, knobs: PlanetKnobs): LiveWindow => {
        const pixels = shown.pixels.value
        const frame = bodyFrameCells(shown.metadata, pixels, knobs)
        const baseScale = liveFramingScale(shown.metadata, camera.aspect, knobs)
        const requiredZoom = resting ? zoom : Math.min(zoom, destination)
        const visible = visibleCellsAtUnitZoom(pixels, baseScale, camera.aspect) / requiredZoom
        const pxPerCell = baseScale * bufferHeight / (STAGE_HEIGHT * Math.max(1, pixels)) * requiredZoom
        const cached = picture?.planet === shown && picture.pixels === pixels && picture.cap === maxTargetSide ? picture : undefined
        if (!resting && cached?.screenResolution && cached.frameCells === frame) {
            const required = Math.min(frame, Math.max(bufferWidth, bufferHeight) / pxPerCell)
            if (cached.windowCells >= required) return cached
        }
        const art = chooseLiveWindow(frame, visible, maxTargetSide, resting, cached?.screenResolution ? undefined : cached)
        return resting ? chooseScreenWindow(art, pxPerCell, screenCap, wasScreenResolution) : art
    }

    const draw = (renderer: WebGPURenderer, shown: PlanetRuntime): void => {
        const target = targetOf(shown)
        const knobs = shown.knobs()
        const pixels = shown.pixels.value
        const window = windowFor(shown, knobs)
        const { frameCells, windowCells, side } = window
        const extent = frameCells / Math.max(1, pixels)
        const offset = (frameCells - windowCells) / 2
        // A pulsar's frame follows its knobs, so it is fitted on every draw.
        shown.group.scale.setScalar(cameraHeight / extent)
        let touchedPicture = false
        try {
            if (offset !== 0) bodyCamera.setViewOffset(frameCells, frameCells, offset, offset, windowCells, windowCells)
            else bodyCamera.clearViewOffset()
            shown.prepareFrame?.(renderer, bodyCamera, side, undefined, true, windowCells)
            touchedPicture = picture?.target === target && (target.width !== side || target.height !== side)
            target.setSize(side, side)
            renderer.setClearColor(0x000000, 0)
            renderer.setRenderTarget(target)
            touchedPicture = picture?.target === target
            renderer.render(scene, bodyCamera)
        } catch (error) {
            if (touchedPicture) {
                releasePicturePlanet()
                picture = null
                shownView = null
            }
            throw error
        } finally {
            if (offset !== 0) bodyCamera.clearViewOffset()
            renderer.setRenderTarget(null)
        }
        if (picture && picture.target !== target) picture.target.dispose()
        if (picture && picture.planet !== shown) retire(picture.planet)
        picture = { ...window, planet: shown, target, metadata: shown.metadata, extent, pixels, cap: maxTargetSide, knobs }
        requestedWindow = window
        if (resting) wasScreenResolution = window.screenResolution === true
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
            if (planet !== next) wasScreenResolution = false
            planet = next
            scene.add(next.group)
            fitBody()
        },
        syncBody: (maxSide, width, height, textureLimit) => {
            maxTargetSide = maxSide
            bufferWidth = width
            bufferHeight = height
            screenCap = Math.min(textureLimit, Math.max(width, height))
            fitBody()
        },
        setAberration: (on) => {
            if (on === aberration) return
            aberration = on
            zoomRevision += 1
        },
        setZoom: (next, nextDestination, nextResting) => {
            if (!(Number.isFinite(next) && next > 0 && Number.isFinite(nextDestination) && nextDestination > 0)) return
            if (next === zoom && nextDestination === destination && nextResting === resting) return
            zoom = next
            destination = nextDestination
            resting = nextResting
            zoomRevision += 1
            if (planet) {
                const window = windowFor(planet, planet.knobs())
                const regimeChanged = resting && wasScreenResolution !== (window.screenResolution === true)
                if (regimeChanged || (!sameWindow(window, requestedWindow) && !sameWindow(window, picture))) targetRevision += 1
                requestedWindow = window
            }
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
                const screenResolution = picture.screenResolution && bufferWidth > 0 && bufferHeight > 0
                const pixelHeight = STAGE_HEIGHT / bufferHeight
                const visible = screenResolution
                    ? Math.max(bufferWidth, bufferHeight) * pixelHeight * picture.pixels / baseScale
                    : visibleCellsAtUnitZoom(picture.pixels, baseScale, camera.aspect)
                const displayedZoom = coveredZoom(picture, visible, zoom)
                source.value = picture.target.texture
                quad.scale.setScalar(picture.extent * baseScale * displayedZoom * picture.windowCells / picture.frameCells)
                quad.position.set(0, 0, 0)
                if (screenResolution) {
                    const pixelWidth = STAGE_HEIGHT * camera.aspect / bufferWidth
                    // A square cannot match both viewport parities when one axis is odd and the other even.
                    if (resting && Math.abs(quad.scale.y / pixelHeight - picture.side) < picture.side * SNAP_EPSILON) {
                        quad.scale.y = picture.side * pixelHeight
                        quad.position.x = ((bufferWidth - picture.side) % 2) * pixelWidth / 2
                        quad.position.y = ((bufferHeight - picture.side) % 2) * pixelHeight / 2
                    }
                    quad.scale.x = quad.scale.y * pixelWidth / pixelHeight
                }
                stageFraction.value = quad.scale.y / STAGE_HEIGHT
                targetSide.value = picture.side
                zoomResting.value = resting ? 1 : 0
                channelShift.value = aberration ? CHROMATIC_ABERRATION_FRACTION * STAGE_HEIGHT * camera.aspect / quad.scale.x : 0
                renderer.setClearColor(0x000000, 0)
                // Null across the blit: a throwing one must leave hit tests on neither a disposed planet nor an unseen one.
                shownView = null
                renderer.render(blitScene, camera)
                shownView = { planet: picture.planet, baseScale, zoom: displayedZoom, aspect: camera.aspect }
            }
            return settled
        },
        build,
        warm: (renderer, mesh, depthBuffer, layer = mesh.material as Material) => {
            const target = depthBuffer ? solidTarget : flatTarget
            const state = buildsOf(renderer, target)
            if (state.ready.has(layer) || state.failed.has(layer) || state.building.has(layer) || state.attempted.has(layer)) return null
            state.attempted.add(layer)
            const { depth } = renderer
            const previous = renderer.getRenderTarget()
            const { visible, material: worn } = mesh
            try {
                mesh.visible = true
                mesh.material = layer
                renderer.setRenderTarget(target)
                renderer.depth = depthBuffer
                return startBuild(state, mesh, bodyCamera, scene, true)
            } catch (error: unknown) {
                console.error('Background shader warmup failed; foreground builds will retry.', error)
                return null
            } finally {
                mesh.visible = visible
                mesh.material = worn
                renderer.depth = depth
                renderer.setRenderTarget(previous)
            }
        },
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
