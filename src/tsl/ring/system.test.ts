import { Mesh, PerspectiveCamera, type WebGPURenderer } from 'three/webgpu'
import { expect, it } from 'vitest'
import { createLightRig, defaultLight, DEFAULT_DITHER, DEFAULT_LOOK } from '../lightRig'
import { defaultRing, standingRing } from './spec'
import { createRingSystem } from './system'

const create = (hold = (_mesh: Mesh, _build: Promise<void>) => {}) => createRingSystem({
    rig: createLightRig(true), span: 10, pixels: () => 100, rotation: () => 0, tip: () => 0, frameCells: () => 400,
    afterBuilds: (_, free) => free(), hold,
})

it('reuses the warmed ring alone and keeps peer shadows when isolating a layer', () => {
    const rings = create()
    const warm = rings.warmMesh('bands')!
    expect(warm.visible).toBe(false)
    expect(warm.parent).toBe(rings.object)
    expect(rings.present()).toBe(false)
    expect(rings.warmMesh('rubble')).toBeNull()
    rings.set([defaultRing()])
    expect(warm.visible).toBe(true)
    rings.set([defaultRing(), standingRing()])
    expect(warm.visible).toBe(false)
    expect(rings.warmMesh('ice')).toBeNull()
    const peer = rings.object.children.find((mesh) => mesh.visible && mesh.name === 'Ring 1')!
    rings.setRingHidden(false, 0)
    expect(peer.visible).toBe(true)
    rings.set([defaultRing(), { ...standingRing(), on: false }])
    expect(warm.visible).toBe(true)
    expect(peer.visible).toBe(false)
    rings.dispose()
})

it('switches rock materials without replacing the belt geometry', () => {
    const rings = create()
    const rocks = { ...defaultRing(), style: 'broken' as const }
    rings.set([rocks])
    const rock = rings.object.getObjectByName('Rocky ring') as Mesh
    const solo = rock.material
    rings.set([rocks, standingRing()])
    expect(rock.material).not.toBe(solo)
    rings.set([rocks])
    expect(rings.object.getObjectByName('Rocky ring')).toBe(rock)
    expect(rock.material).toBe(solo)
    rings.dispose()
})

it('reports only the shadow builds needed by the latest live frame', async () => {
    const held: Promise<void>[] = []
    const rings = create((_, done) => { held.push(done) })
    rings.setLighting([defaultLight([0, 0])], DEFAULT_LOOK, DEFAULT_DITHER)
    const renderer = {
        compileAsync: async () => {}, getRenderTarget: () => null, setRenderTarget: () => {},
    } as unknown as WebGPURenderer
    const frame = () => rings.prepareFrame(renderer, new PerspectiveCamera(), 400, true)
    rings.set([defaultRing()])
    frame()
    expect(rings.shadowPending()).toBe(true)
    rings.set([])
    frame()
    expect(rings.shadowPending()).toBe(false)
    rings.set([defaultRing()])
    frame()
    expect(held).toHaveLength(1)
    expect(rings.shadowPending()).toBe(true)
    await Promise.all(held)
    expect(rings.shadowPending()).toBe(false)
    rings.dispose()
})

it('replaces Ring 1 peer mesh only when a peer style changes and keeps the solo mesh intact', () => {
    const rings = create()
    const solo = rings.warmMesh('bands')!
    const bands = defaultRing()
    const classic = standingRing()
    const braid = { ...standingRing(), style: 'braid' as const }
    rings.set([bands, classic])
    const withClassic = rings.object.children.find((mesh) => mesh.visible && mesh.name === 'Ring 1')!
    expect(withClassic).not.toBe(solo)
    rings.set([bands, { ...classic, density: 0.9, pitch: 25 }])
    expect(rings.object.children.find((mesh) => mesh.visible && mesh.name === 'Ring 1')).toBe(withClassic)
    rings.set([bands, braid])
    const withBraid = rings.object.children.find((mesh) => mesh.visible && mesh.name === 'Ring 1')!
    expect(withBraid).not.toBe(withClassic)
    expect(withBraid).not.toBe(solo)
    expect(withClassic.parent).toBeNull()
    rings.set([bands, { ...braid, density: 0.3 }])
    expect(rings.object.children.find((mesh) => mesh.visible && mesh.name === 'Ring 1')).toBe(withBraid)
    rings.set([bands])
    expect(solo.visible).toBe(true)
    expect(withBraid.visible).toBe(false)
    rings.dispose()
})

it('replaces a rocky ring peer material when peer style changes while keeping solo material and geometry', () => {
    const rings = create()
    const rocks = { ...defaultRing(), style: 'rubble' as const }
    rings.set([rocks])
    const rock = rings.object.getObjectByName('Rocky ring') as Mesh
    const solo = rock.material
    rings.set([rocks, standingRing()])
    const classicPeer = rock.material
    expect(classicPeer).not.toBe(solo)
    rings.set([rocks, { ...standingRing(), style: 'braid' as const }])
    const braidPeer = rock.material
    expect(braidPeer).not.toBe(classicPeer)
    expect(braidPeer).not.toBe(solo)
    expect(rings.object.getObjectByName('Rocky ring')).toBe(rock)
    rings.set([rocks])
    expect(rings.object.getObjectByName('Rocky ring')).toBe(rock)
    expect(rock.material).toBe(solo)
    rings.dispose()
})

it('updates visibility across 3-ring, 2-ring, and 1-ring transitions and disposes cleanly', () => {
    const rings = create()
    const bands = defaultRing()
    const classic = standingRing()
    const ice = { ...standingRing(), style: 'ice' as const, distance: 1.3 }
    const visibleNames = () => rings.object.children.filter((mesh) => mesh.visible && /^Ring \d+$/.test(mesh.name)).map((mesh) => mesh.name).sort()
    rings.set([bands, classic, ice])
    expect(visibleNames()).toEqual(['Ring 1', 'Ring 2', 'Ring 3'])
    rings.set([bands, classic])
    expect(visibleNames()).toEqual(['Ring 1', 'Ring 2'])
    rings.set([bands])
    expect(visibleNames()).toEqual(['Ring 1'])
    rings.dispose()
})

it('keeps solo shaders while rings are level, and the crossing ones through a drag back to level', () => {
    const rings = create()
    const shownRing = (name: string) => rings.object.children.find((mesh) => mesh.visible && mesh.name === name) as Mesh
    const inner = defaultRing()
    const outer = { ...defaultRing(), distance: 1.2 }
    const rocks = { ...outer, style: 'rubble' as const }
    const tilted = { equatorial: false, pitch: 40 }
    rings.set([inner])
    const solo = shownRing('Ring 1')
    rings.set([inner, outer])
    expect(shownRing('Ring 1')).toBe(solo)
    const [first, second] = rings.warmPeers().map(({ mesh }) => mesh)
    expect([first!.visible, second!.visible]).toEqual([false, false])
    rings.set([inner, { ...outer, ...tilted, shadow: false }])
    expect(shownRing('Ring 2')).toBe(second)
    expect(shownRing('Ring 1')).toBe(solo)
    rings.set([inner, { ...outer, ...tilted }])
    expect([shownRing('Ring 1'), shownRing('Ring 2')]).toEqual([first, second])
    expect(rings.warmPeers()).toEqual([])
    rings.set([inner, outer])
    expect(shownRing('Ring 1')).toBe(first)

    rings.set([inner, rocks])
    const belt = rings.object.getObjectByName('Rocky ring') as Mesh
    const worn = belt.material
    const { mesh, material } = rings.warmPeers().find((build) => build.mesh === belt)!
    expect(material).not.toBe(worn)
    expect(mesh.material).toBe(worn)
    rings.set([inner, { ...rocks, ...tilted }])
    expect((rings.object.getObjectByName('Rocky ring') as Mesh).material).toBe(material)
    rings.dispose()
})
