import {
    AlwaysDepth, Group, LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, RenderTarget,
    Vector3, type Camera, type Material, type Object3D, type Scene, type WebGPURenderer,
} from 'three/webgpu'
import { Fn, If, depth, dot, float, floor, length, max, screenCoordinate, select, sqrt, uniform, vec4 } from 'three/tsl'
import { MAX_RINGS } from '../settings'
import type { NF, NV2, NV3, UF } from '../common'
import { buildFailed } from '../../gpu'
import { DEFAULT_DITHER, DEFAULT_LOOK, defaultLight, effectiveLights, writeLightRig, type DitherMode, type LightRig, type LightSource, type PlanetLook } from '../lightRig'
import { createScene, gridPoint, starHeight, writeLightPlaces, type PeerShadow, type StarHost } from './common'
import type { PlanetDisk } from '../disk/view'
import { createRubble } from './rubble'
import { createShaderRing } from './shaderRing'
import { HOST_RADIUS, LONG_LOOP, PLANET_BODY, farthest, halfHeight, isDisk, isRocky, matchesPlanet, outerEdge, tiltOf, type Host, type RingSpec, type SheetStyle } from './spec'

// Few planets wear a Disk, so its shaders stay out of the first download
let disks: typeof import('../disk/view') | null = null
let disksLoading: Promise<void> | null = null
/* Null once loaded. Until then a planet's Disk stays empty. */
export const loadDisks = (): Promise<void> | null => disks ? null
    : disksLoading ??= import('../disk/view').then((loaded) => { disks = loaded }).finally(() => { disksLoading = null })

// Live units
const LIVE_WRAP = 1000

/* Host loops the live view plays as one, so a slow ring creeps. Always divides the wrap's loop count. */
export const liveStretch = (span: number): number => {
    const loops = Math.max(1, Math.round(LIVE_WRAP / span))
    for (let stretch = LONG_LOOP; stretch <= loops; stretch += 1) if (loops % stretch === 0) return stretch
    return loops
}

export interface RingSystemOptions {
    // For a planet; a star passes `star`
    readonly rig?: LightRig
    readonly star?: StarHost
    // For a planet whose meshes sort against its rings; the rings write it
    readonly depth?: UF
    // Live units in one host loop
    readonly span: number
    readonly pixels: () => number
    // Radians
    readonly rotation: () => number
    readonly frameCells: () => number
    readonly afterBuilds: (meshes: readonly Mesh[], free: () => void) => void
    readonly hold: (mesh: Mesh, build: Promise<void>) => void
    // Degrees
    readonly tip: () => number
}

export interface RingSystem {
    readonly object: Group
    set: (rings: readonly RingSpec[]) => void
    setLighting: (lights: readonly LightSource[], look: PlanetLook, dither: DitherMode) => void
    /* Live units */
    setLiveTime: (time: number) => void
    /* One host loop per unit of phase; the rings' motion spans `loops` of them */
    setLoopPhase: (phase: number, loops?: number) => void
    /* Keeps every shadow. Only `only` stays visible, and `cut` draws the rings before it for depth alone. */
    setRingHidden: (hidden: boolean, only?: number, cut?: boolean) => void
    present: () => boolean
    shown: () => boolean
    warmMesh: (style: SheetStyle) => Mesh | null
    /* Builds to warm for each solo ring beside a shadow-casting one */
    warmPeers: () => { readonly mesh: Mesh, readonly material: Material }[]
    shadowPending: () => boolean
    /* A live frame never waits on a shadow build: it draws without the shadow until the build lands */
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

// Rubble and Broken share their shaders, and each look of a Disk has separate ones
const kindOf = (ring: RingSpec): string => isRocky(ring.style) ? 'rock' : isDisk(ring) ? ring.disk.look : ring.style

export const createRingSystem = ({ rig, star, depth: hostDepth, span, pixels, rotation, frameCells, afterBuilds, hold, tip }: RingSystemOptions): RingSystem => {
    const scene = createScene(star ?? { depth: hostDepth })
    const shadowTarget = createShadowTarget()
    if (rig?.ringShadow) rig.ringShadow.value = shadowTarget.texture

    // The host's layers are flat, so this writes its near half into the depth buffer and resets the rest of the frame
    const globeMaterial = new MeshBasicNodeMaterial({ transparent: true, colorWrite: false, depthFunc: AlwaysDepth })
    globeMaterial.fragmentNode = Fn(() => {
        const cell = floor(screenCoordinate.xy).sub(scene.origin)
        const ball = () => {
            const spot = gridPoint(cell, scene.pixels).toVar()
            const inside = length(spot).lessThan(scene.radius.mul(0.99998))
            return select(inside, sqrt(max(scene.radius.mul(scene.radius).sub(dot(spot, spot)), 0.0)), scene.depth.negate())
        }
        const near = star ? starHeight(scene, cell) : ball()
        depth.assign(scene.depth.sub(near).div(scene.depth.mul(2.0))).toStack()
        return vec4(0.0)
    })()
    const globe = new Mesh(new PlaneGeometry(1, 1), globeMaterial)
    globe.frustumCulled = false
    globe.renderOrder = 0
    globe.name = 'Ring depth'

    const object = new Group()
    // Ahead of a star's Disk, which draws ahead of the rings; three.js sorts by the innermost group's order
    const reset = Object.assign(new Group(), { renderOrder: 1000 })
    const share = star?.share
    if (!share) {
        reset.add(globe)
        object.add(reset)
    }

    const slots = Array.from({ length: MAX_RINGS }, (_, index) => {
        const local = { ...createScene(star), slot: index, pixels: scene.pixels, origin: scene.origin, radius: scene.radius, depth: scene.depth, step: scene.step }
        if (star) for (const { value } of [local.lights[0]!, local.handles[0]!]) value.set(0, 0, 0)
        const rubble = createRubble(local, index, afterBuilds)
        object.add(rubble.view)
        if (!star) object.add(rubble.shadow.resolve)
        return {
            index, scene: local, shader: createShaderRing(local, index, afterBuilds), peerKey: '', peered: false,
            ring: undefined as RingSpec | undefined, rubble, disk: null as PlanetDisk | null,
            castsTo: Array.from({ length: MAX_RINGS }, () => uniform(0)),
            shadowMaps: null as { renderer: WebGPURenderer, key: string } | null,
        }
    })
    // The star draws its Disk, but the rings' depth range must hold it
    let hostDisk: RingSpec | undefined
    let ringHidden = false
    let only: number | undefined
    let cutting = false
    let working: readonly LightSource[] = []
    let clock: { live: true, time: number } | { live: false, phase: number, loops: number } = { live: true, time: 0 }
    let revision = 0
    let peerFnSerial = 0
    const pending = new Map<object, WebGPURenderer>()
    const builds = new WeakMap<object, WeakMap<WebGPURenderer, 'building' | 'ready' | 'failed'>>()

    type Slot = typeof slots[number]
    const peerShadow = (caster: Slot, receiver: Slot, ring: RingSpec): PeerShadow => {
        const enabled = caster.castsTo[receiver.index]!
        const createPeerShadow = () => Fn(([cell, point, toLight, reach, light]: [NV2, NV3, NV3, NF, NF]) => {
            if (isDisk(ring)) return caster.disk!.shadePeer(ring.disk.look, cell, point, toLight, reach)
            if (!isRocky(ring.style)) return caster.shader.shadePeer(ring.style as SheetStyle, cell, point, toLight, reach)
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
        // three.js caches a layout function with its first shader's uniform names, so each fragment build, keyed by cell, gets one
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

    const castersOf = (receiver: Slot): Slot[] => slots.filter((caster) => caster !== receiver && caster.ring?.on && (!isDisk(caster.ring) || caster.disk))
    // Covers every caster choice baked into peerShadows, so a matching key needs no rebuild
    const keyOf = (casters: readonly Slot[]): string => casters.map(({ index, ring }) => index + kindOf(ring!)).join()
    const bindPeers = (receiver: Slot, casters: readonly Slot[]): void => {
        const key = keyOf(casters)
        if (receiver.peerKey === key) return
        receiver.peerKey = key
        receiver.scene.peerShadows = casters.map((caster) => peerShadow(caster, receiver, caster.ring!))
    }
    const syncPeers = (receiver: Slot, ring: RingSpec, host: Host): void => {
        if (star) return
        const casters = castersOf(receiver)
        // A drag back through level keeps the crossing shaders, since the solo ones may not be built
        receiver.peered = casters.some((caster) => caster.ring!.shadow && crosses(caster.ring!, ring, host))
            || (receiver.peered && receiver.peerKey === keyOf(casters))
        if (receiver.peered) bindPeers(receiver, casters)
        if (isRocky(ring.style)) receiver.rubble.setPeers(receiver.peered)
    }
    const visible = ({ ring, index }: Slot): boolean => !!ring?.on && !ringHidden && (only === undefined || only === index || (cutting && index < only))
    const shown = (): boolean => slots.some(visible)
    const meshesOf = ({ ring, shader, disk }: Slot, peered: boolean) => !ring?.on || isRocky(ring.style) ? null
        : isDisk(ring) ? disk?.meshes(ring.disk.look, peered) ?? null : shader.meshes(ring.style as SheetStyle, peered)
    const meshesNow = (slot: Slot) => meshesOf(slot, slot.peered)
    const syncVisibility = (): void => {
        for (const slot of slots) {
            const { ring, shader, disk } = slot
            const current = meshesNow(slot)
            for (const pair of [...shader.all(), ...disk?.all() ?? []]) {
                if (!pair.view.parent) {
                    pair.view.renderOrder = 1
                    object.add(pair.view)
                    if (!star && !pair.shadow.parent) object.add(pair.shadow)
                }
                pair.view.visible = pair === current && visible(slot)
                pair.shadow.visible = false
            }
            const painted = !cutting || slot.index === only
            for (const mesh of [...current ? [current.view] : [], ...slot.rubble.view.children as Mesh[]]) {
                ;(mesh.material as Material).colorWrite = painted
                // Unpainted depth cuts only what draws after it
                mesh.renderOrder = cutting && painted ? 2 : 1
            }
            slot.rubble.view.visible = !!ring && isRocky(ring.style) && visible(slot)
            slot.rubble.shadow.resolve.visible = false
        }
        // A cut pass keeps the whole picture's depth
        globe.visible = shown() || (cutting && slots.some(({ ring }) => ring?.on))
    }
    syncVisibility()

    const rootOf = (node: Object3D): Object3D => {
        let root = node
        while (root.parent) root = root.parent
        return root
    }

    /* Builds the pipeline in the background; true once it is ready */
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
        ...star?.body() ?? PLANET_BODY, tilt: -rotation() * 180 / Math.PI, pixels: pixels(), tip: tip(),
        // A star's live clocks already carry its turns and, in a group, its pace
        ...(star && clock.live && { turns: 1, pace: undefined }),
    })
    let shine = ''
    let shineDither: DitherMode = DEFAULT_DITHER
    const lightFrom = (color: string, dither: DitherMode): void => {
        if (color === shine && dither === shineDither) return
        ;[shine, shineDither] = [color, dither]
        for (const slot of slots) writeLightRig(slot.scene.rig, [{ ...defaultLight([0, 0]), color }], DEFAULT_LOOK, dither)
    }

    return {
        object,
        set: (next) => {
            if (next.length > MAX_RINGS) throw new RangeError('Too many rings.')
            hostDisk = star ? next.find((ring) => isDisk(ring) && ring.on) : undefined
            for (const slot of slots) {
                const given = next[slot.index]
                const ring = star && !share?.suns && given && isDisk(given) ? undefined : given
                if (ring?.on && isDisk(ring) && disks) slot.disk ??= disks.createPlanetDisk(slot.scene, slot.index, afterBuilds)
                if (!ring?.on || !slot.ring || kindOf(ring) !== kindOf(slot.ring)) slot.peered = false
                slot.ring = ring
                slot.shadowMaps = null
            }
            const host = currentHost()
            for (const slot of slots) if (slot.ring?.on) syncPeers(slot, slot.ring, host)
            revision += 1
            syncVisibility()
            for (const { ring, rubble } of slots) {
                if (ring?.on && isRocky(ring.style)) {
                    // Written here because the live view finds visible meshes before its first frame
                    rubble.write(ring, currentHost(), clock.live ? liveStretch(span) : clock.loops)
                } else rubble.release()
                if (!ring?.on || !ring.shadow || !isRocky(ring.style)) rubble.shadow.shrink(0)
            }
            if (!next.some((ring) => ring.on && ring.shadow)) shadowTarget.setSize(1, 1)
        },
        setLighting: (lights, look, dither) => {
            if (star) return lightFrom(star.color(), dither)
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
        setRingHidden: (hidden, selected, cut = false) => {
            if (hidden === ringHidden && selected === only && cut === cutting) return
            ringHidden = hidden
            only = selected
            cutting = cut
            revision += 1
            syncVisibility()
        },
        present: () => slots.some(({ ring }) => ring !== undefined),
        shown,
        warmMesh: (style) => {
            if (slots[0]!.peered) return null
            const { view } = slots[0]!.shader.meshes(style, false)
            if (!view.parent) syncVisibility()
            return view
        },
        warmPeers: () => slots.flatMap((slot) => {
            const { ring, peered, rubble } = slot
            const casters = castersOf(slot)
            if (star || !ring?.on || peered || !casters.some((caster) => caster.ring!.shadow)) return []
            bindPeers(slot, casters)
            if (isRocky(ring.style)) {
                const mesh = rubble.view.children[0] as Mesh | undefined
                return mesh ? [{ mesh, material: rubble.peerMaterial() }] : []
            }
            const view = meshesOf(slot, true)?.view
            if (!view) return []
            if (!view.parent) syncVisibility()
            return [{ mesh: view, material: view.material as Material }]
        }),
        shadowPending: () => pending.size > 0,
        prepareFrame: (renderer, camera, side, live, windowCells) => {
            if (live) pending.clear()
            if (rig) rig.ringShadowSide.value = 0
            const active = slots.flatMap((slot) => slot.ring?.on ? [{ spec: slot.ring, slot }] : [])
            if (active.length === 0) return
            const art = pixels()
            const cells = frameCells()
            const fragments = windowCells === undefined ? art * side / cells : art * (side / windowCells)
            const origin = (side - fragments) / 2
            const [aside, below] = share?.spot().map((cells) => cells * fragments / art) ?? [0, 0]
            const view = !live && camera instanceof PerspectiveCamera && camera.view?.enabled ? camera.view : null
            const host = currentHost()
            if (star) lightFrom(star.color(), shineDither)
            scene.pixels.value = fragments
            scene.step.value = art / fragments
            scene.radius.value = host.radius
            scene.origin.value.set(
                (view ? (view.fullWidth - fragments) / 2 - view.offsetX : origin) + aside!,
                (view ? (view.fullHeight - fragments) / 2 - view.offsetY : origin) + below!,
            )
            scene.depth.value = share?.depth() ?? Math.max(1, ...[...active.map(({ spec }) => spec), ...hostDisk ? [hostDisk] : []].map((spec) => {
                const height = isRocky(spec.style) || isDisk(spec) ? halfHeight(spec, host) : spec.width * spec.thickness + spec.scale
                return outerEdge(spec, host) + height
            })) + 1
            globe.scale.setScalar(cells / art + 1)
            const stretch = clock.live ? liveStretch(span) : clock.loops
            const [loop, turn] = clock.live ? star?.clocks(clock.time) ?? [clock.time, clock.time] : [clock.phase, clock.phase]
            for (const caster of slots) {
                for (const enabled of caster.castsTo) enabled.value = 0
            }
            const masks: Mesh[] = []
            for (const { spec, slot } of active) {
                const { scene: local, shader, rubble, disk } = slot
                // The slot's offset is fixed, so a still only needs the host's clock
                const time = matchesPlanet(spec.speed) ? turn : loop
                const phase = clock.live ? time / (stretch * span) + slot.index / MAX_RINGS : time / clock.loops
                writeLightPlaces(local, working, tiltOf(spec, host).pole, HOST_RADIUS)
                const rocks = isRocky(spec.style) ? rubble : undefined
                if (rocks) {
                    rocks.write(spec, host, stretch, fragments)
                    rocks.setPhase(phase)
                } else if (isDisk(spec)) {
                    disk?.write(spec, host, fragments, clock.live ? loop / span : clock.phase)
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
            if (!rig || masks.length === 0) return
            castShadow(renderer, camera, side, masks)
            rig.ringShadowSide.value = fragments
            rig.ringShadowFrom.value.copy(scene.origin.value)
        },
        revision: () => revision,
        dispose: () => {
            for (const { shader, rubble, disk } of slots) {
                shader.dispose()
                disk?.dispose()
                rubble.dispose()
            }
            globe.geometry.dispose()
            globeMaterial.dispose()
            shadowTarget.dispose()
        },
    }
}
