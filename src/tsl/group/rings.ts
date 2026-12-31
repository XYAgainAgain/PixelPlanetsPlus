import { Group, Mesh, MeshBasicNodeMaterial, Vector3, Vector4, type Camera, type WebGPURenderer } from 'three/webgpu'
import { Discard, Fn, If, depth, uniform, vec2, vec4 } from 'three/tsl'
import { diskOf, type DiskLookId, type Disk } from '../disk/spec'
import { createStarDisk } from '../disk/view'
import { dropTree } from '../dispose'
import { DEFAULT_LOOK, hueOf, type DitherMode } from '../lightRig'
import { FLATTEST, type StarHost, type Sun } from '../ring/common'
import { EVERYONE, isDisk, poseOf, type RingSpec } from '../ring/spec'
import { createRingSystem, liveStretch, type RingSystem } from '../ring/system'
import type { Picture, StarClock } from '../star/core'
import type { Free } from '../star/kept'
import { artPixel, createDisc, ringFace, starFace } from '../star/shape'
import { SLOTS } from '../star/spec'
import type { StarShared } from '../star/uniforms'
import { kelvinOf } from './light'
import { createWipes, standAt, type Stand } from './marks'
import type { MeasuredStar } from './measure'
import type { Nova } from './nova'
import { axisOf, ease, type Layout } from './orbits'
import { clockKey, isMatched, ringsOn, type RingHost, type Worn } from './ringHosts'
import { layer, type Ready } from './star'
import type { StreamStand } from './ribbon'
import type { Stream } from './stream'
import type { Pose, System } from './system'

// Draw orders, past every star's slot
const RINGS = 1000
const SURFACE = SLOTS.indexOf('Surface')
const RADIAN = Math.PI / 180
// Loops after which every ring's live clock starts over
const RUN = liveStretch(1)
const wrapRun = (value: number): number => value - Math.floor(value / RUN) * RUN

export interface Wearer { readonly u: StarShared, readonly colors: () => readonly string[] }
interface Placed {
    readonly system: System
    readonly rings: readonly RingSpec[]
    readonly wearers: readonly Wearer[]
    readonly stars: readonly MeasuredStar[]
    readonly layout: Layout
    readonly orbit: Pose
    // Each star's drawn Tilt and Tip, in degrees
    readonly poses: readonly Pick<Pose, 'tilt' | 'tip'>[]
    readonly disks: readonly Picture['disk'][]
    readonly spots: readonly (readonly [number, number])[]
    readonly across: number
    // Art pixels across the stars' picture, then across the one that the rings widen
    readonly cells: number
    readonly whole: number
    readonly dither: DitherMode
    readonly gas: { readonly part: Stream, readonly donor: number, readonly receiver: number } | null
    readonly shell: { readonly part: Nova, readonly bursts: boolean } | null
}

/* Art pixels toward the viewer. A star sits on a whole pixel, so its depth moves with it in the orbit's plane, or two flat rings there would trade places. */
const slideOf = ({ layout, spots, across, orbit }: Placed, i: number): number => {
    const [{ x, y }, [a, b], axis] = [layout.places[i]!, spots[i]!, axisOf(orbit)]
    const kept = ease(0.8 * FLATTEST, FLATTEST, Math.abs(axis[2]))
    return kept && -kept * (axis[0] * (a - x * across) + axis[1] * (b - y * across)) / axis[2]
}
const standOf = (placed: Placed, i: number): number => placed.layout.places[i]!.z * placed.across + slideOf(placed, i)

/* Art pixels that each half of a ring around everyone stands off, to make up for `slideOf`: twice its most */
const clearOf = (orbit: Pose): number => {
    const [x, y, z] = axisOf(orbit)
    return (Math.abs(x) + Math.abs(y)) / Math.max(Math.abs(z), FLATTEST)
}

/* A star's near side, as depth alone */
const createFloor = (u: StarShared, stand: Stand): Mesh => {
    const { geometry, raw, position } = createDisc(u)
    const material = new MeshBasicNodeMaterial({ transparent: true, colorWrite: false })
    material.positionNode = position
    material.fragmentNode = Fn(() => {
        const face = starFace(u, artPixel(u, raw)).toVar()
        If(face.y.lessThan(0.5), () => { Discard() })
        depth.assign(standAt(stand, face.x.mul(u.pixels).mul(0.5))).toStack()
        return vec4(0.0)
    })()
    return Object.assign(new Mesh(geometry, material), { frustumCulled: false, name: 'Ring depth' })
}
const createFloors = (u: StarShared, half: Stand['half']) => {
    const stand = { half, away: uniform(0) }
    // In body widths, as the Disk's view takes them
    const [reach, away] = [uniform(1), uniform(0)]
    const disk = createStarDisk({ frame: u.frame, pixels: u.pixels, ditherMode: u.ditherMode, cropOffset: u.ditherCropOffset, depth: reach, away, face: (flat) => starFace(u, flat) })
    const halves = new Map<DiskLookId, readonly Mesh[]>()
    const root = new Group().add(layer(RINGS + 1).add(createFloor(u, stand)))
    const over = layer(RINGS + 1)
    root.add(over)
    return {
        root, stand,
        place: (placed: Placed, i: number): void => {
            const { spots, stars, across, disks } = placed
            const { cells, ball } = stars[i]!
            root.scale.setScalar(cells / across)
            root.position.set(spots[i]![0] / across, -spots[i]![1] / across, 0)
            stand.away.value = standOf(placed, i)
            const worn = disks[i]
            if (worn && !halves.has(worn.shape.look)) {
                const { far, near } = disk.meshes(worn.shape.look)
                halves.set(worn.shape.look, [far, near])
                over.add(far, near)
            }
            for (const [look, meshes] of halves) for (const mesh of meshes) mesh.visible = look === worn?.shape.look
            if (!worn) return
            disk.write(worn.shape, worn, ball, worn.phase)
            reach.value = half.value / ball
            away.value = stand.away.value / ball
        },
    }
}

/* One star's rings, or the ones around everyone */
const createWearer = (id: string, wearer: Wearer | null, count: number, free: Free) => {
    let host!: RingHost
    let clocks: StarHost['clocks'] = () => [0, 0]
    let [spot, pose, cells, reach]: [readonly [number, number], Pick<Pose, 'tilt' | 'tip'>, number, number] = [[0, 0], { tilt: 0, tip: 0 }, 1, 1]
    const away = uniform(0)
    const suns: readonly Sun[] | null = wearer ? null : Array.from({ length: count }, () => ({ at: uniform(new Vector3()), light: uniform(new Vector4()) }))
    const system: RingSystem = createRingSystem({
        star: {
            body: () => host, clocks: (phase) => clocks(phase), color: () => wearer?.colors()[SURFACE] ?? '#ffffff',
            face: wearer ? ringFace(wearer.u) : () => vec2(0.0), depth: uniform(10),
            share: { away, depth: () => reach, spot: () => spot, ...(suns && { suns }) },
        },
        span: 1, pixels: () => host.pixels, rotation: () => -pose.tilt * RADIAN, frameCells: () => cells, tip: () => pose.tip, afterBuilds: free, hold: () => {},
    })
    system.object.renderOrder = RINGS + 2
    let worn: readonly Worn[] | null = null
    return {
        system, wearer, count,
        setClocks: (next: typeof clocks): void => { clocks = next },
        place: (next: readonly Worn[], placed: Placed, half: number): void => {
            const { spots, stars, layout, orbit, poses, across, whole, wearers, system: { bodies }, dither } = placed
            const i = bodies.findIndex((body) => body.id === id)
            host = next.find((each) => each.host.id === id)!.host
            const { pixels } = host
            ;[cells, reach] = [whole, half / pixels]
            ;[spot, pose] = i < 0 ? [[0, 0], orbit] : [spots[i]!, poses[i]!]
            away.value = (i < 0 ? clearOf(orbit) : standOf(placed, i)) / pixels
            if (suns) {
                // Weaker than real light, or a giant would leave its partner none to give
                const powers = stars.map((star) => star.width * kelvinOf(star) ** 2)
                const all = powers.reduce((sum, power) => sum + power, 0)
                suns.forEach(({ at, light }, n) => {
                    const { x, y, z } = layout.places[n]!
                    at.value.set(x, -y, z).multiplyScalar(across / pixels)
                    const { r, g, b } = hueOf(wearers[n]!.colors()[SURFACE]!)
                    light.value.set(r, g, b, powers[n]! / all)
                })
            }
            system.setLighting([], DEFAULT_LOOK, dither)
            if (worn !== next) {
                worn = next
                system.set(next.map(({ ring, host: { id: other }, fitted }) => fitted && other === id ? fitted : { ...ring, on: false }))
            }
            system.object.scale.setScalar(pixels / across)
            system.object.position.set(spot[0] / across, -spot[1] / across, 0)
        },
    }
}
type WearerRings = ReturnType<typeof createWearer>

/* Every ring of a group, drawn after its stars against one shared depth. `free` waits for running shader builds. */
export const createGroupRings = (free: Free) => {
    const half = uniform(1)
    const root = Object.assign(new Group(), { name: 'Rings', visible: false })
    const clean = createWipes()()
    root.add(layer(RINGS).add(clean))

    const all = new Map<string, WearerRings>()
    const floors = new Map<StarShared, ReturnType<typeof createFloors>>()
    const twin = (): { readonly root: Group, readonly stand: StreamStand } => {
        const group = layer(RINGS + 1)
        root.add(group)
        return { root: group, stand: { half, away: uniform(0), bend: uniform(0) } }
    }
    const [flow, blast] = [twin(), twin()]
    let clock: { readonly live: boolean, readonly phase: number, readonly loops: number } = { live: true, phase: 0, loops: 1 }
    const paces = new Map<string, { rate: number, shift: number }>()
    let only: number | null | undefined

    const keyOf = ({ ring, host }: Worn): string => clockKey(host.id, isMatched(ring))
    const rateOf = ({ ring, host }: Worn): number => isMatched(ring) ? host.turns : host.pace
    const shiftOf = (worn: Worn): number => paces.get(keyOf(worn))?.shift ?? worn.ring.shift ?? 0
    const wornDisks = new WeakMap<RingSpec, { readonly live: Disk, readonly loop: Disk }>()
    const inPass = (worn: Worn): boolean => worn.ring.on && worn.fitted !== null && !(isDisk(worn.ring) && worn.host.id !== EVERYONE)

    return {
        root,
        /* Call it at each edit. A ring holds still while its star's loop changes; a `fresh` one starts at its saved place. */
        pace: (system: System, rings: readonly RingSpec[], pixels: number, { phase, live, fresh }: StarClock): void => {
            const used = new Set<string>()
            for (const worn of ringsOn(system, rings, pixels)) {
                const key = keyOf(worn)
                if (used.has(key)) continue
                used.add(key)
                const [known, rate] = [paces.get(key), rateOf(worn)]
                if (!known || fresh) paces.set(key, { rate, shift: worn.ring.shift ?? 0 })
                else if (known.rate !== rate) paces.set(key, { rate, shift: live ? wrapRun(known.shift + (known.rate - rate) * phase) : known.shift })
            }
            for (const key of paces.keys()) if (!used.has(key)) paces.delete(key)
        },
        setLiveTime: (phase: number): void => { clock = { live: true, phase, loops: 1 }; for (const { system } of all.values()) system.setLiveTime(phase) },
        setLoopPhase: (phase: number, loops = 1): void => { clock = { live: false, phase, loops }; for (const { system } of all.values()) system.setLoopPhase(phase, loops) },
        saved: (system: System, rings: readonly RingSpec[], pixels: number): readonly RingSpec[] => ringsOn(system, rings, pixels).map((worn) => {
            const { shift: _, ...ring } = worn.ring
            const shift = Math.round(shiftOf(worn) * 1e4) % (RUN * 1e4) / 1e4
            return shift === (worn.ring.shift ?? 0) ? worn.ring : { ...ring, ...(shift && { shift }) }
        }),
        /* The Disk that a star's scene draws */
        diskOf: (worn: readonly Worn[], id: string, pose: Pick<Pose, 'tilt' | 'tip'>): Picture['disk'] => {
            const found = worn.find(({ ring, host, fitted }) => host.id === id && ring.on && isDisk(ring) && fitted)
            const fitted = found?.fitted
            if (!found || !fitted || !isDisk(fitted)) return null
            const { rims, pace, turns } = found.host
            const shapes = wornDisks.get(fitted) ?? { live: diskOf(fitted, { rims }), loop: diskOf(fitted, { rims, pace }) }
            wornDisks.set(fitted, shapes)
            const { live, phase } = clock
            return { shape: live ? shapes.live : shapes.loop, ...poseOf(fitted, pose), spin: turns, phase: live ? wrapRun(phase * pace + shiftOf(found)) : phase }
        },
        /* Leaves out a nova that isn't `ready` */
        arrange: (placed: Placed, ready: Ready): void => {
            const { system, rings, wearers, spots, stars, across, cells, whole, gas, shell } = placed
            const worn = ringsOn(system, rings, across)
            const shown = worn.filter(inPass)
            root.visible = shown.length > 0 && only !== null
            for (const [id, each] of all) {
                const i = system.bodies.findIndex((body) => body.id === id)
                if (shown.some(({ host }) => host.id === id) && (i < 0 ? id === EVERYONE && each.count === stars.length : each.wearer?.u === wearers[i]!.u)) continue
                all.delete(id)
                dropTree(each.system.object, free, each.system.dispose)
            }
            if (!shown.length) return
            half.value = whole * 0.55 + 32
            clean.scale.setScalar((whole + 2) / across)
            for (const u of floors.keys()) if (!wearers.some((wearer) => wearer.u === u)) {
                dropTree(floors.get(u)!.root, free)
                floors.delete(u)
            }
            wearers.forEach(({ u }, i) => {
                const floor = floors.get(u) ?? createFloors(u, half)
                if (!floors.has(u)) { floors.set(u, floor); root.add(floor.root) }
                floor.place(placed, i)
            })
            if (gas) flow.stand.bend.value = slideOf(placed, gas.donor) - slideOf(placed, gas.receiver)
            for (const [{ root: group, stand }, part, i] of [[flow, gas?.part, gas?.receiver], [blast, shell?.part, shell?.part.burster]] as const) {
                const meshes = part ? [part.stand(stand)].flat() : []
                for (const old of group.children.filter((mesh) => !meshes.includes(mesh as Mesh))) dropTree(old, free)
                if (meshes.length > group.children.length) group.add(...meshes)
                if (i === undefined) continue
                group.scale.setScalar(cells / across)
                group.position.set(spots[i]![0] / across, -spots[i]![1] / across, 0)
                stand.away.value = standOf(placed, i)
            }
            for (const mesh of blast.root.children) mesh.visible = shell?.bursts === true && ready(mesh as Mesh)
            for (const id of new Set(shown.map(({ host }) => host.id))) {
                const i = system.bodies.findIndex((body) => body.id === id)
                const each = all.get(id) ?? createWearer(id, wearers[i] ?? null, stars.length, free)
                if (!all.has(id)) {
                    all.set(id, each)
                    root.add(each.system.object)
                    if (clock.live) each.system.setLiveTime(clock.phase)
                    else each.system.setLoopPhase(clock.phase, clock.loops)
                }
                const { pace, turns } = shown.find(({ host }) => host.id === id)!.host
                const [steady, matched] = [false, true].map((is) => paces.get(clockKey(id, is))?.shift ?? 0) as [number, number]
                each.setClocks((phase) => [phase * pace + steady, phase * turns + matched])
                each.system.setRingHidden(false, only ?? undefined, typeof only === 'number')
                each.place(worn, placed, half.value)
            }
        },
        prepare: (renderer: WebGPURenderer, camera: Camera, side: number, live: boolean, windowCells?: number): void => {
            if (root.visible) for (const { system } of all.values()) system.prepareFrame(renderer, camera, side, live, windowCells)
        },
        /* A nova's part, to build ahead */
        hidden: (): readonly Mesh[] => root.visible ? blast.root.children as Mesh[] : [],
        /* One ring for an export pass, cut by all that stands before it; null for none */
        isolate: (ring: number | null | undefined): void => { only = ring },
        dispose: (): void => { for (const { system } of all.values()) system.dispose() },
    }
}
