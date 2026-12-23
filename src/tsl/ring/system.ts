import {
    AlwaysDepth, Group, LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, RenderTarget,
    Vector3, type Camera, type Material, type Object3D, type Scene, type WebGPURenderer,
} from 'three/webgpu'
import { Fn, If, depth, dot, float, floor, length, max, screenCoordinate, select, sqrt, uniform, vec4 } from 'three/tsl'
import { MAX_RINGS } from '../settings'
import type { NF, NV2, NV3 } from '../common'
import { buildFailed } from '../../gpu'
import { effectiveLights, writeLightRig, type DitherMode, type LightRig, type LightSource, type PlanetLook } from '../lightRig'
import { createScene, gridPoint, writeLightPlaces, type PeerShadow } from './common'
import { createRubble } from './rubble'
import { createShaderRing } from './shaderRing'
import { HOST_RADIUS, LONG_LOOP, farthest, halfHeight, isRocky, outerEdge, tiltOf, type Host, type RingSpec, type StyleId } from './spec'

// The live clock's wrap
const LIVE_WRAP = 1000

/* Planet loops the live view plays as one, so a slow ring creeps: the first divisor of the wrap's loop count from LONG_LOOP up */
export const liveStretch = (span: number): number => {
    const loops = Math.max(1, Math.round(LIVE_WRAP / span))
    for (let stretch = LONG_LOOP; stretch <= loops; stretch += 1) if (loops % stretch === 0) return stretch
    return loops
}

export interface RingSystemOptions {
    readonly rig: LightRig
    // Live units in one planet loop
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
    /* One planet loop per unit of phase; the rings' motion spans `loops` of them. */
    setLoopPhase: (phase: number, loops?: number) => void
    // An isolated planet layer hides the ring and keeps its shadow.
    setRingHidden: (hidden: boolean, only?: number) => void
    present: () => boolean
    shown: () => boolean
    warmMesh: (style: StyleId) => Mesh | null
    /* Builds to warm for each solo ring that has a shadow-casting ring beside it. */
    warmPeers: () => { readonly mesh: Mesh, readonly material: Material }[]
    shadowPending: () => boolean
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

// Rubble and Broken share their shaders.
const kindOf = (style: StyleId): string => isRocky(style) ? 'rock' : style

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
            index, scene: local, shader: createShaderRing(local, index, afterBuilds), peerKey: '', peered: false,
            ring: undefined as RingSpec | undefined, rubble,
            castsTo: Array.from({ length: MAX_RINGS }, () => uniform(0)),
            shadowMaps: null as { renderer: WebGPURenderer, key: string } | null,
        }
    })
    let ringHidden = false
    let only: number | undefined
    let working: readonly LightSource[] = []
    let clock: { live: true, time: number } | { live: false, phase: number, loops: number } = { live: true, time: 0 }
    let revision = 0
    let peerFnSerial = 0
    const pending = new Map<object, WebGPURenderer>()
    const builds = new WeakMap<object, WeakMap<WebGPURenderer, 'building' | 'ready' | 'failed'>>()

    type Slot = typeof slots[number]
    const peerShadow = (caster: Slot, receiver: Slot, style: StyleId): PeerShadow => {
        const enabled = caster.castsTo[receiver.index]!
        const createPeerShadow = () => Fn(([cell, point, toLight, reach, light]: [NV2, NV3, NV3, NF, NF]) => {
            if (!isRocky(style)) return caster.shader.shadePeer(style, cell, point, toLight, reach)
            const shade = float(0).toVar()
            for (let i = 0; i < caster.scene.lights.length; i += 1) {
                If(light.equal(i), () => { shade.assign(caster.rubble.shadow.shadePeer(cell, point, i)) })
            }
            return shade
        }).setLayout({
            name: 'ringPeerShadow' + caster.index + '_' + (++peerFnSerial), type: 'float',
            inputs: [
                { name: 'cell', type: 'vec2' }, { name: 'point', type: 'vec3' }, { name: 'toLight', type: 'vec3' },
                { name: 'reach', type: 'float' }, { name: 'light', type: 'float' },
            ],
        })
        // Three caches layout functions with the first shader's uniform names. Each fragment build shares one cell across its lights and glints.
        const byCell = new WeakMap<NV2, ReturnType<typeof createPeerShadow>>()
        return (cell, point, toLight, reach, light) => {
            let shadePeer = byCell.get(cell)
            if (!shadePeer) {
                shadePeer = createPeerShadow()
                byCell.set(cell, shadePeer)
            }
            const shaded = float(0).toVar()
            If(enabled.greaterThan(0), () => {
                shaded.assign(shadePeer(cell, point, toLight, reach, float(light)))
            })
            return shaded
        }
    }

    // Isolating a layer hides the other rings but keeps their shadows.
    const castersOf = (receiver: Slot): Slot[] => slots.filter((caster) => caster !== receiver && caster.ring?.on)
    // Encodes every caster choice baked into peerShadows, so a matching key needs no rebuild.
    const keyOf = (casters: readonly Slot[]): string => casters.map(({ index, ring }) => index + kindOf(ring!.style)).join()
    const bindPeers = (receiver: Slot, casters: readonly Slot[]): void => {
        const key = keyOf(casters)
        if (receiver.peerKey === key) return
        receiver.peerKey = key
        receiver.scene.peerShadows = casters.map((caster) => peerShadow(caster, receiver, caster.ring!.style))
    }
    const syncPeers = (receiver: Slot, ring: RingSpec, host: Host): void => {
        const casters = castersOf(receiver)
        // A drag back through level keeps the crossing shaders, since the solo ones may not be built.
        receiver.peered = casters.some((caster) => caster.ring!.shadow && crosses(caster.ring!, ring, host))
            || (receiver.peered && receiver.peerKey === keyOf(casters))
        if (receiver.peered) bindPeers(receiver, casters)
        if (isRocky(ring.style)) receiver.rubble.setPeers(receiver.peered)
    }
    const visible = ({ ring, index }: Slot): boolean => !!ring?.on && !ringHidden && (only === undefined || only === index)
    const shown = (): boolean => slots.some(visible)
    const meshesNow = ({ ring, shader, peered }: Slot) => ring?.on && !isRocky(ring.style) ? shader.meshes(ring.style, peered) : null
    const syncVisibility = (): void => {
        for (const slot of slots) {
            const { ring, shader } = slot
            const current = meshesNow(slot)
            for (const pair of shader.all()) {
                if (!pair.view.parent) {
                    pair.view.renderOrder = 1
                    object.add(pair.view)
                    if (!pair.shadow.parent) object.add(pair.shadow)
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
        if (!state || state === 'building') pending.set(material, renderer)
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
            }).finally(() => {
                if (pending.get(material) === renderer) pending.delete(material)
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
                const ring = next[slot.index]
                if (!ring?.on || !slot.ring || kindOf(ring.style) !== kindOf(slot.ring.style)) slot.peered = false
                slot.ring = ring
                slot.shadowMaps = null
            }
            const host = currentHost()
            for (const slot of slots) if (slot.ring?.on) syncPeers(slot, slot.ring, host)
            revision += 1
            syncVisibility()
            for (const { ring, rubble } of slots) {
                if (ring?.on && isRocky(ring.style)) {
                    // The live view discovers visible meshes before its first frame.
                    rubble.write(ring, currentHost(), clock.live ? liveStretch(span) : clock.loops)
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
        setLoopPhase: (phase, loops = 1) => { clock = { live: false, phase, loops } },
        setRingHidden: (hidden, selected) => {
            if (hidden === ringHidden && selected === only) return
            ringHidden = hidden
            only = selected
            revision += 1
            syncVisibility()
        },
        present: () => slots.some(({ ring }) => ring !== undefined),
        shown,
        warmMesh: (style) => {
            if (slots[0]!.peered || isRocky(style)) return null
            const { view } = slots[0]!.shader.meshes(style, false)
            if (!view.parent) syncVisibility()
            return view
        },
        warmPeers: () => slots.flatMap((slot) => {
            const { ring, peered, shader, rubble } = slot
            const casters = castersOf(slot)
            if (!ring?.on || peered || !casters.some((caster) => caster.ring!.shadow)) return []
            bindPeers(slot, casters)
            if (isRocky(ring.style)) {
                const mesh = rubble.view.children[0] as Mesh | undefined
                return mesh ? [{ mesh, material: rubble.peerMaterial() }] : []
            }
            const { view } = shader.meshes(ring.style, true)
            if (!view.parent) syncVisibility()
            return [{ mesh: view, material: view.material as Material }]
        }),
        shadowPending: () => pending.size > 0,
        prepareFrame: (renderer, camera, side, live, windowCells) => {
            if (live) pending.clear()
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
            const stretch = clock.live ? liveStretch(span) : clock.loops
            for (const caster of slots) {
                for (const enabled of caster.castsTo) enabled.value = 0
            }
            const masks: Mesh[] = []
            for (const { spec, slot } of active) {
                const { scene: local, shader, rubble } = slot
                // A slot's offset is reproducible in a still that only saves the planet clock.
                const phase = clock.live ? clock.time / (stretch * span) + slot.index / MAX_RINGS : clock.phase / clock.loops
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
                } else {
                    const shadow = meshesNow(slot)?.shadow
                    if (shadow && (!live || shadowReady(renderer, camera, shadow))) masks.push(shadow)
                }
                for (const index of peers) slot.castsTo[index]!.value = 1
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
