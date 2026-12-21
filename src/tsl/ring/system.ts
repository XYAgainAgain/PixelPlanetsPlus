import {
    AlwaysDepth, Group, LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, RenderTarget,
    Vector3, type Camera, type Object3D, type Scene, type WebGPURenderer,
} from 'three/webgpu'
import { Fn, If, depth, dot, float, floor, length, max, screenCoordinate, select, sqrt, uniform, vec4 } from 'three/tsl'
import { MAX_RINGS } from '../settings'
import type { NF, NV2, NV3 } from '../common'
import { buildFailed } from '../../gpu'
import { effectiveLights, writeLightRig, type DitherMode, type LightRig, type LightSource, type PlanetLook } from '../lightRig'
import { createScene, gridPoint, writeLightPlaces } from './common'
import { createRubble } from './rubble'
import { createShaderRing } from './shaderRing'
import { HOST_RADIUS, farthest, halfHeight, isRocky, outerEdge, tiltOf, type Host, type RingSpec } from './spec'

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
    set: (rings: readonly RingSpec[]) => void
    setLighting: (lights: readonly LightSource[], look: PlanetLook, dither: DitherMode) => void
    /* Live units, as the planet's live clock runs */
    setLiveTime: (time: number) => void
    /* 0–1 is one export loop */
    setLoopPhase: (phase: number) => void
    // An isolated planet layer hides the ring and keeps its shadow.
    setRingHidden: (hidden: boolean, only?: number) => void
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

const crosses = (a: RingSpec, b: RingSpec, host: Host): boolean => {
    const aPole = new Vector3(...tiltOf(a, host).pole)
    const bPole = new Vector3(...tiltOf(b, host).pole)
    return aPole.cross(bPole).lengthSq() >= 1e-8
}

export const createRingSystem = ({ rig, span, pixels, rotation, frameCells, afterBuilds, hold, tip }: RingSystemOptions): RingSystem => {
    const scene = createScene()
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

    const slots = Array.from({ length: MAX_RINGS }, (_, index) => {
        const local = { ...createScene(), pixels: scene.pixels, origin: scene.origin, radius: scene.radius, depth: scene.depth }
        const rubble = createRubble(local, index, afterBuilds)
        object.add(rubble.view, rubble.shadow.resolve)
        return {
            index, scene: local, shader: createShaderRing(local, index),
            ring: undefined as RingSpec | undefined, rubble,
            castsTo: Array.from({ length: MAX_RINGS }, () => ({ sheet: uniform(0), rock: uniform(0) })),
            shadowMaps: null as { renderer: WebGPURenderer, key: string } | null,
        }
    })
    let ringHidden = false
    let only: number | undefined
    let working: readonly LightSource[] = []
    let clock: { live: true, time: number } | { live: false, phase: number } = { live: true, time: 0 }
    let revision = 0
    const builds = new WeakMap<object, WeakMap<WebGPURenderer, 'building' | 'ready' | 'failed'>>()

    for (const caster of slots) {
        const createPeerShadow = () => Fn(([cell, point, toLight, reach, light, sheet, rock]: [NV2, NV3, NV3, NF, NF, NF, NF]) => {
            const shade = caster.shader.shadePeer(cell, point, toLight, reach, sheet).toVar()
            If(rock.greaterThan(0), () => {
                for (let i = 0; i < caster.scene.lights.length; i += 1) {
                    If(light.equal(i), () => { shade.addAssign(caster.rubble.shadow.shadePeer(cell, point, i)) })
                }
            })
            return shade
        }).setLayout({
            name: 'ringPeerShadow' + caster.index, type: 'float',
            inputs: [
                { name: 'cell', type: 'vec2' }, { name: 'point', type: 'vec3' }, { name: 'toLight', type: 'vec3' },
                { name: 'reach', type: 'float' }, { name: 'light', type: 'float' },
                { name: 'sheet', type: 'float' }, { name: 'rock', type: 'float' },
            ],
        })
        // Three caches layout functions with the first shader's uniform names. Each fragment build shares one cell across its lights and glints.
        const byCell = new WeakMap<NV2, ReturnType<typeof createPeerShadow>>()
        for (const receiver of slots) {
            if (receiver === caster) continue
            const { sheet, rock } = caster.castsTo[receiver.index]!
            receiver.scene.peerShadows.push((cell, point, toLight, reach, light) => {
                let shadePeer = byCell.get(cell)
                if (!shadePeer) {
                    shadePeer = createPeerShadow()
                    byCell.set(cell, shadePeer)
                }
                const shaded = float(0).toVar()
                If(sheet.add(rock).greaterThan(0), () => {
                    shaded.assign(shadePeer(cell, point, toLight, reach, float(light), sheet, rock))
                })
                return shaded
            })
        }
    }

    type Slot = typeof slots[number]
    const visible = ({ ring, index }: Slot): boolean => !!ring?.on && !ringHidden && (only === undefined || only === index)
    const shown = (): boolean => slots.some(visible)
    const meshesNow = ({ ring, shader }: Slot) => ring && !isRocky(ring.style) ? shader.meshes(ring.style) : null
    const syncVisibility = (): void => {
        for (const slot of slots) {
            const { ring, shader } = slot
            const current = meshesNow(slot)
            for (const pair of shader.all()) {
                if (!pair.view.parent) {
                    pair.view.renderOrder = 1
                    object.add(pair.view, pair.shadow)
                }
                pair.view.visible = pair === current && visible(slot)
                pair.shadow.visible = false
            }
            slot.rubble.view.visible = !!ring && isRocky(ring.style) && visible(slot)
            slot.rubble.shadow.resolve.visible = false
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

    const castShadow = (renderer: WebGPURenderer, camera: Camera, side: number, meshes: readonly Mesh[]): void => {
        const root = rootOf(object)
        const hidden = new Map<Object3D, boolean>()
        root.traverse((node) => { if (node !== root) hidden.set(node, node.visible) })
        const target = renderer.getRenderTarget()
        try {
            for (const node of hidden.keys()) node.visible = false
            for (const mesh of meshes) {
                for (let node: Object3D | null = mesh; node && node !== root; node = node.parent) node.visible = true
            }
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
            if (next.length > MAX_RINGS) throw new RangeError('Too many rings.')
            for (const slot of slots) {
                slot.ring = next[slot.index]
                slot.shadowMaps = null
            }
            revision += 1
            syncVisibility()
            for (const { ring, rubble } of slots) {
                if (ring?.on && isRocky(ring.style)) {
                    // The live view discovers visible meshes before its first frame.
                    rubble.write(ring, currentHost(), clock.live ? liveStretch(span) : 1)
                } else rubble.release()
                if (!ring?.on || !ring.shadow || !isRocky(ring.style)) rubble.shadow.shrink(0)
            }
            if (!next.some((ring) => ring.on && ring.shadow)) shadowTarget.setSize(1, 1)
        },
        setLighting: (lights, look, dither) => {
            const previousCount = working.length
            working = effectiveLights(lights).map(({ light }) => light)
            for (const slot of slots) {
                writeLightRig(slot.scene.rig, lights, look, dither)
                if (working.length < previousCount) slot.shadowMaps = null
                slot.rubble.shadow.shrink(slot.ring?.on && slot.ring.shadow && isRocky(slot.ring.style) ? working.length : 0)
            }
        },
        setLiveTime: (time) => { clock = { live: true, time } },
        setLoopPhase: (phase) => { clock = { live: false, phase } },
        setRingHidden: (hidden, selected) => {
            if (hidden === ringHidden && selected === only) return
            ringHidden = hidden
            only = selected
            revision += 1
            syncVisibility()
        },
        present: () => slots.some(({ ring }) => ring !== undefined),
        shown,
        prepareFrame: (renderer, camera, side, live, windowCells) => {
            rig.ringShadowSide.value = 0
            const active = slots.flatMap((slot) => slot.ring?.on ? [{ spec: slot.ring, slot }] : [])
            if (active.length === 0) return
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
            scene.depth.value = Math.max(1, ...active.map(({ spec }) => {
                const height = isRocky(spec.style) ? halfHeight(spec, host) : spec.width * spec.thickness + spec.scale
                return outerEdge(spec, host) + height
            })) + 1
            globe.scale.setScalar(cells / art + 1)
            const stretch = clock.live ? liveStretch(span) : 1
            for (const caster of slots) {
                for (const { rock, sheet } of caster.castsTo) rock.value = sheet.value = 0
            }
            const masks: Mesh[] = []
            for (const { spec, slot } of active) {
                const { scene: local, shader, rubble } = slot
                // A slot's offset is reproducible in a still that only saves the planet clock.
                const phase = clock.live ? clock.time / (stretch * span) + slot.index / MAX_RINGS : clock.phase
                writeLightPlaces(local, working, tiltOf(spec, host).pole, HOST_RADIUS)
                const rocks = isRocky(spec.style) ? rubble : undefined
                if (rocks) {
                    rocks.write(spec, host, stretch, fragments)
                    rocks.setPhase(phase)
                } else {
                    shader.write(spec, host, stretch, fragments, view !== null)
                    shader.setPhase(phase - Math.floor(phase))
                }
                if (!spec.shadow || working.length === 0) continue
                const peers = active.filter(({ spec: other, slot: receiver }) => receiver !== slot && crosses(spec, other, host))
                    .map(({ slot: receiver }) => receiver.index)
                if (rocks) {
                    const shadow = rocks.shadow
                    const extent = peers.length ? farthest(spec, host) : HOST_RADIUS
                    shadow.setExtent(extent)
                    const caster = shadow.casters.children[0] as Mesh | undefined
                    if (!caster) continue
                    if (live) {
                        shadow.pointCamera(0)
                        const mapReady = shadowReady(renderer, shadow.camera, caster, shadow.target)
                        const maskReady = shadowReady(renderer, camera, shadow.resolve)
                        if (!mapReady || !maskReady) continue
                    }
                    const key = view ? JSON.stringify([phase, host.pixels, host.tilt, host.tip, extent, scene.depth.value, working.map(({ position }) => position)]) : ''
                    if (!view || slot.shadowMaps?.renderer !== renderer || slot.shadowMaps.key !== key) {
                        shadow.draw(renderer, working.length, host.pixels, live)
                        slot.shadowMaps = view ? { renderer, key } : null
                    }
                    masks.push(shadow.resolve)
                    for (const index of peers) slot.castsTo[index]!.rock.value = 1
                } else {
                    for (const index of peers) slot.castsTo[index]!.sheet.value = 1
                    const shadow = meshesNow(slot)?.shadow
                    if (shadow && (!live || shadowReady(renderer, camera, shadow))) masks.push(shadow)
                }
            }
            if (masks.length === 0) return
            castShadow(renderer, camera, side, masks)
            rig.ringShadowSide.value = fragments
            rig.ringShadowFrom.value.copy(scene.origin.value)
        },
        revision: () => revision,
        dispose: () => {
            for (const { shader, rubble } of slots) {
                shader.dispose()
                rubble.dispose()
            }
            globe.geometry.dispose()
            globeMaterial.dispose()
            shadowTarget.dispose()
        },
    }
}
