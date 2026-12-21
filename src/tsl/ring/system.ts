import {
    AlwaysDepth, Group, LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, RenderTarget,
    type Camera, type Object3D, type Scene, type WebGPURenderer,
} from 'three/webgpu'
import { Fn, depth, dot, floor, length, max, screenCoordinate, select, sqrt, vec4 } from 'three/tsl'
import { buildFailed } from '../../gpu'
import { effectiveLights, writeLightRig, type DitherMode, type LightRig, type LightSource, type PlanetLook } from '../lightRig'
import { createScene, gridPoint, writeLightPlaces } from './common'
import { createRubble, type Rubble } from './rubble'
import { createShaderRing } from './shaderRing'
import { HOST_RADIUS, halfHeight, isRocky, outerEdge, tiltOf, type Host, type RingSpec } from './spec'

// Fewest export loops the live view plays as one long loop, so a slow ring visibly creeps
const LONG_LOOP = 16
// The live clock's wrap
const LIVE_WRAP = 1000

/* The fewest export loops of `span` live units, from LONG_LOOP up, whose total divides the live wrap. */
export const liveStretch = (span: number): number => {
    const loops = Math.max(1, Math.round(LIVE_WRAP / span))
    for (let stretch = LONG_LOOP; stretch <= loops; stretch += 1) if (loops % stretch === 0) return stretch
    return loops
}

export interface RingSystemOptions {
    readonly rig: LightRig
    // Live units in one export loop of the planet
    readonly span: number
    readonly pixels: () => number
    // Radians, as the planet's layers turn
    readonly rotation: () => number
    readonly frameCells: () => number
    readonly afterBuilds: (meshes: readonly Mesh[], free: () => void) => void
    readonly hold: (mesh: Mesh, build: Promise<void>) => void
    // Degrees the north pole leans toward the viewer
    readonly tip: () => number
}

export interface RingSystem {
    readonly object: Group
    set: (ring: RingSpec | undefined) => void
    setLighting: (lights: readonly LightSource[], look: PlanetLook, dither: DitherMode) => void
    /* Live units, as the planet's live clock runs */
    setLiveTime: (time: number) => void
    /* 0–1 is one export loop */
    setLoopPhase: (phase: number) => void
    // An isolated planet layer hides the ring and keeps its shadow.
    setRingHidden: (hidden: boolean) => void
    present: () => boolean
    shown: () => boolean
    /* A live frame never waits on a shadow build: it draws without the shadow until the build lands. */
    prepareFrame: (renderer: WebGPURenderer, camera: Camera, side: number, live: boolean, windowCells?: number) => void
    revision: () => number
    dispose: () => void
}

const createShadowTarget = (): RenderTarget => {
    const target = new RenderTarget(1, 1, {
        depthBuffer: false, stencilBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
    })
    target.texture.colorSpace = LinearSRGBColorSpace
    return target
}

export const createRingSystem = ({ rig, span, pixels, rotation, frameCells, afterBuilds, hold, tip }: RingSystemOptions): RingSystem => {
    const scene = createScene()
    const shader = createShaderRing(scene, 0)
    const shadowTarget = createShadowTarget()
    if (rig.ringShadow) rig.ringShadow.value = shadowTarget.texture

    // The planet's layers are flat, so this gives the near half of its ball to the depth buffer, and resets the rest of the frame.
    const globeMaterial = new MeshBasicNodeMaterial({ transparent: true, colorWrite: false, depthFunc: AlwaysDepth })
    globeMaterial.fragmentNode = Fn(() => {
        const spot = gridPoint(floor(screenCoordinate.xy).sub(scene.origin), scene.pixels).toVar()
        const inside = length(spot).lessThan(scene.radius.mul(0.99998))
        const near = select(inside, sqrt(max(scene.radius.mul(scene.radius).sub(dot(spot, spot)), 0.0)), scene.depth.negate())
        depth.assign(scene.depth.sub(near).div(scene.depth.mul(2.0))).toStack()
        return vec4(0.0)
    })()
    const globe = new Mesh(new PlaneGeometry(1, 1), globeMaterial)
    globe.frustumCulled = false
    globe.renderOrder = 0
    globe.name = 'Ring depth'

    const object = new Group()
    object.add(globe)

    let rubble: Rubble | undefined
    let ring: RingSpec | undefined
    let ringHidden = false
    let working: readonly LightSource[] = []
    let clock: { live: true, time: number } | { live: false, phase: number } = { live: true, time: 0 }
    let revision = 0
    let shadowMaps: { renderer: WebGPURenderer, key: string } | null = null
    const builds = new WeakMap<object, WeakMap<WebGPURenderer, 'building' | 'ready' | 'failed'>>()

    const shown = (): boolean => !!ring?.on && !ringHidden
    const meshesNow = () => ring && !isRocky(ring.style) ? shader.meshes(ring.style) : null
    const syncVisibility = (): void => {
        const current = meshesNow()
        for (const pair of shader.all()) {
            if (!pair.view.parent) {
                pair.view.renderOrder = 1
                object.add(pair.view, pair.shadow)
            }
            pair.view.visible = pair === current && shown()
            pair.shadow.visible = false
        }
        if (ring && isRocky(ring.style) && !rubble) {
            rubble = createRubble(scene, 0, afterBuilds)
            object.add(rubble.view, rubble.shadow.resolve)
        }
        if (rubble) {
            rubble.view.visible = !!ring && isRocky(ring.style) && shown()
            rubble.shadow.resolve.visible = false
        }
        globe.visible = shown()
    }
    syncVisibility()

    const rootOf = (node: Object3D): Object3D => {
        let root = node
        while (root.parent) root = root.parent
        return root
    }

    /* Builds the shadow pass's pipeline in the background; true once it is ready. */
    const shadowReady = (renderer: WebGPURenderer, camera: Camera, mesh: Mesh, target = shadowTarget): boolean => {
        const material = mesh.material
        const states = builds.get(material) ?? new WeakMap<WebGPURenderer, 'building' | 'ready' | 'failed'>()
        builds.set(material, states)
        const state = states.get(renderer)
        if (state) return state === 'ready'
        states.set(renderer, 'building')
        const { depth: depthWas } = renderer
        const previousTarget = renderer.getRenderTarget()
        const wasVisible = mesh.visible
        try {
            renderer.setRenderTarget(target)
            renderer.depth = target.depthBuffer
            mesh.visible = true
            const build = renderer.compileAsync(mesh, camera, rootOf(mesh) as Scene).then(() => buildFailed(renderer, material))
            const done = build.then((failed) => {
                if (failed) console.error('The ring shadow failed to build, so the ring casts none.')
                states.set(renderer, failed ? 'failed' : 'ready')
                revision += 1
            }, () => {
                states.set(renderer, 'failed')
                revision += 1
            })
            hold(mesh, done)
        } finally {
            mesh.visible = wasVisible
            renderer.depth = depthWas
            renderer.setRenderTarget(previousTarget)
        }
        return false
    }

    const castShadow = (renderer: WebGPURenderer, camera: Camera, side: number, mesh: Mesh): void => {
        const root = rootOf(object)
        const hidden = new Map<Object3D, boolean>()
        root.traverse((node) => { if (node !== root) hidden.set(node, node.visible) })
        const target = renderer.getRenderTarget()
        try {
            for (const node of hidden.keys()) node.visible = false
            for (let node: Object3D | null = mesh; node && node !== root; node = node.parent) node.visible = true
            shadowTarget.setSize(side, side)
            renderer.setRenderTarget(shadowTarget)
            renderer.setClearColor(0x000000, 0)
            renderer.render(root as Scene, camera)
        } finally {
            for (const [node, visible] of hidden) node.visible = visible
            renderer.setRenderTarget(target)
        }
    }

    const currentHost = (): Host => ({
        radius: HOST_RADIUS, tilt: -rotation() * 180 / Math.PI, pixels: pixels(), tip: tip(),
    })

    return {
        object,
        set: (next) => {
            shadowMaps = null
            ring = next
            revision += 1
            syncVisibility()
            if (next?.on && isRocky(next.style)) {
                // The live view discovers visible meshes before its first frame.
                rubble?.write(next, currentHost(), clock.live ? liveStretch(span) : 1)
            } else rubble?.release()
            // The texture object stays bound to the planet; only its storage shrinks.
            if (!next?.on || !next.shadow) {
                shadowTarget.setSize(1, 1)
                rubble?.shadow.shrink(0)
            }
        },
        setLighting: (lights, look, dither) => {
            writeLightRig(scene.rig, lights, look, dither)
            // The rig packs its working lights together, so the places skip the same ones.
            const previousCount = working.length
            working = effectiveLights(lights).map(({ light }) => light)
            if (working.length < previousCount) shadowMaps = null
            rubble?.shadow.shrink(working.length)
        },
        setLiveTime: (time) => { clock = { live: true, time } },
        setLoopPhase: (phase) => { clock = { live: false, phase } },
        setRingHidden: (hidden) => {
            if (hidden === ringHidden) return
            ringHidden = hidden
            revision += 1
            syncVisibility()
        },
        present: () => ring !== undefined,
        shown,
        prepareFrame: (renderer, camera, side, live, windowCells) => {
            rig.ringShadowSide.value = 0
            if (!ring) return
            const rocks = isRocky(ring.style) ? rubble : undefined
            if (rocks && !ring.on) return
            const art = pixels()
            const cells = frameCells()
            const fragments = windowCells === undefined ? art * side / cells : art * (side / windowCells)
            const origin = (side - fragments) / 2
            const view = !live && camera instanceof PerspectiveCamera && camera.view?.enabled ? camera.view : null
            const host = currentHost()
            scene.pixels.value = fragments
            scene.radius.value = HOST_RADIUS
            scene.origin.value.set(
                view ? (view.fullWidth - fragments) / 2 - view.offsetX : origin,
                view ? (view.fullHeight - fragments) / 2 - view.offsetY : origin,
            )
            const height = rocks ? halfHeight(ring, host) : ring.width * ring.thickness + ring.scale
            scene.depth.value = Math.max(1, outerEdge(ring, host) + height) + 1
            globe.scale.setScalar(cells / art + 1)
            const stretch = clock.live ? liveStretch(span) : 1
            const phase = clock.live ? clock.time / (stretch * span) : clock.phase
            writeLightPlaces(scene, working, tiltOf(ring, host).pole, HOST_RADIUS)
            if (rocks) {
                rocks.write(ring, host, stretch, fragments)
                rocks.setPhase(phase)
            } else {
                shader.write(ring, host, stretch, fragments, view !== null)
                shader.setPhase(phase - Math.floor(phase))
            }
            if (!ring.on || !ring.shadow || working.length === 0) return
            if (rocks) {
                const shadow = rocks.shadow
                const caster = shadow.casters.children[0] as Mesh | undefined
                if (!caster) return
                if (live) {
                    shadow.pointCamera(0)
                    const mapReady = shadowReady(renderer, shadow.camera, caster, shadow.target)
                    const maskReady = shadowReady(renderer, camera, shadow.resolve)
                    if (!mapReady || !maskReady) return
                }
                const key = view ? JSON.stringify([phase, host.pixels, host.tilt, host.tip, working.map(({ position }) => position)]) : ''
                if (!view || shadowMaps?.renderer !== renderer || shadowMaps.key !== key) {
                    shadow.draw(renderer, working.length, host.pixels, live)
                    shadowMaps = view ? { renderer, key } : null
                }
                castShadow(renderer, camera, side, shadow.resolve)
            } else {
                const shadow = meshesNow()?.shadow
                if (!shadow || (live && !shadowReady(renderer, camera, shadow))) return
                castShadow(renderer, camera, side, shadow)
            }
            rig.ringShadowSide.value = fragments
            rig.ringShadowFrom.value.copy(scene.origin.value)
        },
        revision: () => revision,
        dispose: () => {
            shader.dispose()
            rubble?.dispose()
            globe.geometry.dispose()
            globeMaterial.dispose()
            shadowTarget.dispose()
        },
    }
}
