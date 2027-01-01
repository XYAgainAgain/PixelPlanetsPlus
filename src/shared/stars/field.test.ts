import * as THREE from 'three/webgpu'
import { beforeEach, expect, it, vi } from 'vitest'
import { createStarField } from './field.js'
import { savedKey } from './saved.js'
import type { AnyStar } from './star.js'

const entry: AnyStar = {
    type: 'star', look: { first: 'marble', second: null, mix: 0 },
    colors: ['#ffffff', '#dbecfc', '#a1c9fd', '#709cfd', '#556df5', '#4347ca', '#2c2781', '#b9dcfd', '#6ea2fd', '#414bd7', '#bbc7fe', '#6670ea'],
    corona: { style: 'Glow', reach: 0.5, strength: 0.7, activity: 0.5, flares: 1 },
    settings: { seed: 7, cells: 3, scale: 1, detail: 1, contrast: 0.4, warmth: 0, poles: 0, limb: 0.3, floor: 0.3, cover: 0, patches: 0.4, threads: 0.1, marks: 1, outline: 0, squash: 1, pulse: 0, spin: 0.04, churn: 0.04 },
    pose: { tilt: 0, tip: 0, pivot: 0 },
}
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
camera.position.z = 5
const scene = new THREE.Scene()
const nextTasks = () => new Promise((resolve) => { setTimeout(resolve, 20) })

const createRenderer = (build: (name: string) => Promise<void>) => ({
    outputColorSpace: THREE.SRGBColorSpace, depth: true, stencil: false, autoClear: true, backend: { generateMipmaps: () => {} },
    hasInitialized: () => true, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget: () => {},
    getClearColor: () => {}, getClearAlpha: () => 1, setClearColor: () => {}, render: () => {}, copyTextureToTexture: vi.fn(),
    compileAsync: vi.fn((object: THREE.Object3D) => {
        const mesh = (object instanceof THREE.Scene ? object.children[0] : object) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>
        return build(mesh.material.name)
    }),
})
const createField = (build: (name: string) => Promise<void>, stars: number | AnyStar[] = 1, saved?: Parameters<typeof createStarField>[3]) => {
    const renderer = createRenderer(build)
    const entries = Array.isArray(stars) ? stars : Array<AnyStar>(stars).fill(entry)
    const sources = entries.map((entry, i) => ({ entry, position: new THREE.Vector3(), radius: 1 + i / 10 }))
    return { renderer, field: createStarField(THREE, renderer as unknown as THREE.WebGPURenderer, sources, saved) }
}
const picture = () => ({ image: { width: 256, height: 160, close: vi.fn() } as unknown as ImageBitmap, stars: { [savedKey(entry)]: [0, [-0.12, 0.004]] as const } })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

it.each(['arrives', 'fails'])('starts nothing for a saved picture that %s after a dispose', async (how) => {
    const saved = picture()
    let settle = { resolve: (_: typeof saved) => {}, reject: (_: Error) => {} }
    const { field, renderer } = createField(async () => {}, 2, { saved: new Promise((resolve, reject) => { settle = { resolve, reject } }) })
    const shown = vi.fn()
    const load = field.load(camera, scene, shown)
    field.dispose()
    await expect(load).resolves.toEqual([])
    await nextTasks()
    const built = renderer.compileAsync.mock.calls.length
    if (how === 'arrives') settle.resolve(saved)
    else settle.reject(new Error('No picture'))
    await nextTasks()
    expect(renderer.compileAsync).toHaveBeenCalledTimes(built)
    expect(saved.image.close).toHaveBeenCalledTimes(how === 'arrives' ? 1 : 0)
    expect(shown).not.toHaveBeenCalled()
    expect(console.error).not.toHaveBeenCalled()
})

it('stops at once when a star that lights up disposes of the field', async () => {
    const saved = picture()
    const { field } = createField(async () => {}, 3, { saved })
    const shown = vi.fn(() => { field.dispose() })
    await expect(field.load(camera, scene, shown)).resolves.toEqual([])
    await nextTasks()
    expect(shown).toHaveBeenCalledTimes(1)
    expect(saved.image.close).toHaveBeenCalledTimes(1)
})

it('waits for a star that is already building, and reports its prominences', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const { field } = createField(async (name) => {
        if (name === 'ball marble null') await held
        if (name === 'fire') throw new Error('Refused')
    })
    await field.load(camera, scene)
    field.update(0, camera, 900, scene, { delta: 1 })
    field.update(1, camera, 900, scene, { delta: 1 })
    expect(field.stars[0]?.state).toBe('building')
    const done = vi.fn()
    const load = field.load(camera, scene, undefined, { first: 0 }).then((lost) => { done(lost) })
    await nextTasks()
    expect(done).not.toHaveBeenCalled()
    release()
    await load
    expect(field.stars[0]?.state).toBe('ready')
    expect(done).toHaveBeenCalledWith([0])
})

it('builds ahead only while the camera holds still: the prominences, and then saved coronas, the biggest first', async () => {
    const { field, renderer } = createField(async () => {}, 2, { saved: picture() })
    const enliven = vi.spyOn(field.far, 'enliven')
    const away = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
    away.position.z = 60
    await field.load(away, scene)
    renderer.compileAsync.mockClear()
    const built = () => renderer.compileAsync.mock.calls.map(([object]) => ((object instanceof THREE.Scene ? object.children[0] : object) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.name)
    const run = async (frames: number, move = 0) => {
        for (let i = 0; i < frames; i += 1) {
            away.position.x += move
            field.update(i, away, 900, scene, { delta: 0.1 })
            await nextTasks()
        }
    }
    await run(10, 0.1)
    expect(built()).toEqual([])
    await run(4)
    expect(new Set(built())).toEqual(new Set(['fire']))
    expect(enliven).not.toHaveBeenCalled()
    await run(8)
    expect(enliven.mock.calls.map(([i]) => i)).toEqual([1, 0])
    expect(new Set(built())).toEqual(new Set(['fire', 'far corona glow']))
})

it('builds a hinted star far away before anything else that waits, and drops the hint before it', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const built: string[] = []
    const { field } = createField(async (name) => {
        built.push(name)
        if (name === 'fire') await held
    }, 3, { saved: picture() })
    await field.load(camera, scene)
    built.length = 0
    const [near, dropped, hinted] = field.stars
    const away = new THREE.PerspectiveCamera(60, 1, 0.1, 1000)
    away.position.z = 500
    for (let i = 0; i < 4; i += 1) field.update(i, away, 900, scene, { delta: 0.1 })
    await nextTasks()
    expect(built).toEqual(['fire'])
    const first = field.focus(1)
    const second = field.focus(2)
    field.update(5, away, 900, scene, { delta: 0.1 })
    release()
    await expect(first).resolves.toBe(false)
    await expect(second).resolves.toBe(true)
    await nextTasks()
    expect([near?.state, dropped?.state, hinted?.state]).toEqual(['far', 'far', 'ready'])
    expect(built).toContain('far corona glow')
    expect(built.filter((name) => name === 'ball marble null')).toHaveLength(1)
})

it('keeps the saved picture through a load, and only its coronas after it', async () => {
    const saved = picture()
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const unsaved: AnyStar = { ...entry, look: { first: 'taffy', second: null, mix: 0 } }
    const { field, renderer } = createField(async (name) => { if (name === 'far ball taffy null') await held }, [entry, unsaved, entry], { saved })
    const shown = vi.fn()
    const load = field.load(camera, scene, shown)
    await vi.waitFor(() => { expect(shown).toHaveBeenCalledWith(2) })
    await field.far.enliven(2, () => false)
    for (let i = 0; i < 10; i += 1) field.update(i, camera, 900, scene, { delta: 0.1 })
    expect(saved.image.close).not.toHaveBeenCalled()
    release()
    await load
    await nextTasks()
    expect(shown).toHaveBeenCalledTimes(3)
    expect(renderer.copyTextureToTexture).toHaveBeenCalledTimes(1)
    expect(saved.image.close).toHaveBeenCalledTimes(1)
})

it('uses the geometry of a ball that was thrown away again', async () => {
    const { wardrobe } = createField(async () => {}).field
    const { ball } = wardrobe.partsOf(entry)
    if (!ball) throw new Error('No ball')
    const wear = () => Promise.all(Array.from({ length: 4 }, () => wardrobe.take('ball', ball)))
    const first = await wear()
    first.forEach(wardrobe.give)
    expect(wardrobe.spares()).toBe(3)
    const second = await wear()
    expect(new Set([...first, ...second].map(({ meshes }) => meshes[0]?.geometry)).size).toBe(4)
})

it('gives a star its one look when the ball for two looks that it borrows fails', async () => {
    const pair: AnyStar = { ...entry, look: { first: 'marble', second: 'taffy', mix: 0.3 } }
    const refuse = async (name: string) => { if (name === 'ball marble taffy') throw new Error('Refused') }
    const { field } = createField(refuse, [pair, entry])
    await field.load(camera, scene)
    await expect(field.focus(1)).resolves.toBe(true)
    await expect(field.focus(0)).resolves.toBe(false)
    const other = createField(refuse, [pair, entry]).field
    await other.load(camera, scene)
    await expect(other.warm()).resolves.toEqual([0])
})

it('goes on with the whole saved picture when its coronas cannot be copied', async () => {
    const saved = picture()
    const { field, renderer } = createField(async () => {}, 2, { saved })
    renderer.copyTextureToTexture.mockImplementation(() => { throw new Error('No copy') })
    await expect(field.load(camera, scene)).resolves.toEqual([])
    await field.far.enliven(0, () => false)
    field.far.refresh()
    await nextTasks()
    expect(renderer.copyTextureToTexture).toHaveBeenCalledTimes(1)
    expect(saved.image.close).not.toHaveBeenCalled()
    await field.far.enliven(1, () => false)
    field.far.refresh()
    await nextTasks()
    expect(saved.image.close).toHaveBeenCalledTimes(1)
})

it('waits in warm() for a pulsar, and reports one that lost a layer', async () => {
    const pulsar: AnyStar = {
        type: 'pulsar', look: { style: 'streamers', beams: 'cones' }, corona: null, pose: { tilt: 0, tip: 0, pivot: 0 },
        colors: ['#e3fcff', '#92d4ff', '#4496e1', '#093663', '#97d7ff', '#3b7dcf', '#12294f', '#64b3ff', '#2059b4', '#0b1e40', '#c4f2ff'],
        settings: { arcs: 0.25, beamLength: 1, beamWidth: 0.2, field: 0.7, glow: 0.5, grain: 0.5, lean: 0.4, pulse: 0.5, seed: 12, shutter: 8, size: 0.76, spin: 4.2, star: 0.025, sweepLight: 0.5, sweepWidth: 0.5, sweeps: 2, thickness: 0.97, twist: 0, wobble: 1, wobbleSpeed: 1 },
    }
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    let refused = 0
    const { field } = createField(async (name) => {
        if (!name.startsWith('pulsar')) return
        await held
        if (refused++ === 0) throw new Error('Refused')
    }, [entry, pulsar])
    await field.load(camera, scene)
    const done = vi.fn()
    const warm = field.warm().then(done)
    await nextTasks()
    expect(done).not.toHaveBeenCalled()
    release()
    await warm
    expect(done).toHaveBeenCalledWith([1])
    expect(field.stars[1]?.state).toBe('ready')
})
