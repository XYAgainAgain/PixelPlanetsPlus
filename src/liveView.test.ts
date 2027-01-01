import { PerspectiveCamera, type Mesh, type RenderTarget, type WebGPURenderer } from 'three/webgpu'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { STAGE_HEIGHT, bodyFrameCells, bodyFrameExtent, canonicalFrameSize } from './export/layout'
import { createLiveView } from './liveView'
import { chooseLiveWindow, chooseScreenWindow, coveredZoom, liveTargetSide, visibleCellsAtUnitZoom } from './liveWindow'
import { createPlanet } from './tsl/registry'
import { createPlanetCache } from './planetCache'
import { defaultRing } from './tsl/ring/spec'
import { defaultLight, DEFAULT_DITHER, DEFAULT_LOOK } from './tsl/lightRig'
import { DEFAULT_KNOBS } from './tsl/settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from './tsl/values'
import { loadModel } from './tsl/star/family'

beforeAll(async () => { await Promise.all([loadModel('deadStar'), loadModel('blackHole')]) })

describe('live body target', () => {
    it('uses the export frame exactly for every type, so live and exported pixels line up', () => {
        for (const type of Object.keys(PLANETS) as PlanetTypeId[]) {
            for (const pixels of [12, 100, 137]) {
                expect(liveTargetSide(bodyFrameCells(PLANETS[type], pixels, undefined, 1), 2048)).toBe(canonicalFrameSize(type, pixels, undefined, 1))
            }
        }
    })

    it('frames at least every layer quad, one texel per art pixel', () => {
        for (const metadata of Object.values<PlanetValues>(PLANETS)) {
            // Reach-framed bodies size by what they draw; the quad is only an upper bound.
            if (metadata.reachFrame) continue
            const largest = Math.max(...metadata.layers.map((layer) => layer.quadScale))
            expect(bodyFrameExtent(metadata, 100, undefined, 1)).toBeGreaterThanOrEqual(largest)
        }
    })

    it('caps at the live limit and never collapses below one texel', () => {
        expect(liveTargetSide(6144, 2048)).toBe(2048)
        expect(liveTargetSide(0, 2048)).toBe(1)
    })
})

describe('live window', () => {
    it('keeps the art window for coarse art and switches to a 1:1 blit for mild shrink', () => {
        const art = chooseLiveWindow(1000, 1100, 2048, true)
        expect(chooseScreenWindow(art, 1, 1100, true)).toBe(art)
        expect(chooseScreenWindow(art, 1 - 1e-12, 1100, false)).toBe(art)
        const screen = chooseScreenWindow(art, 0.9133, 1100, false)
        expect(screen).toMatchObject({ side: 914, screenResolution: true })
        expect(screen.windowCells * 0.9133).toBeCloseTo(screen.side)
        expect(coveredZoom(screen, 1200, 1)).toBe(1)
    })

    it('enters screen resolution above half scale and keeps it through small changes at the boundary', () => {
        const art = chooseLiveWindow(1000, 1100, 2048, true)
        expect(chooseScreenWindow(art, 0.4, 1100, true)).toBe(art)
        expect(chooseScreenWindow(art, 0.5, 1100, false)).toBe(art)
        expect(chooseScreenWindow(art, 0.501, 1100, false).screenResolution).toBe(true)
        expect(chooseScreenWindow(art, 0.49, 1100, false)).toBe(art)
        expect(chooseScreenWindow(art, 0.49, 1100, true).screenResolution).toBe(true)
        expect(chooseScreenWindow(art, 0.48, 1100, true)).toBe(art)
        const capped = chooseLiveWindow(7400, 4000, 2048, true)
        const edge = capped.side * 0.5 / capped.windowCells
        expect(chooseScreenWindow(capped, edge * 0.99, 3840, false)).toBe(capped)
        expect(chooseScreenWindow(capped, edge * 1.01, 3840, false).screenResolution).toBe(true)
        expect(chooseScreenWindow(capped, edge * 0.97, 3840, true).screenResolution).toBe(true)
        expect(chooseScreenWindow(capped, edge * 0.95, 3840, true)).toBe(capped)
    })

    it('lets screen resolution reach the long side of a canvas above the art cap', () => {
        const art = chooseLiveWindow(7400, 4000, 2048, true)
        const screen = chooseScreenWindow(art, 0.96, 3840, false)
        expect(art.side).toBe(2048)
        expect(screen).toMatchObject({ side: 3840, windowCells: 4000, screenResolution: true })
    })

    it('covers the longest stage axis with a centered whole-cell window', () => {
        expect(visibleCellsAtUnitZoom(100, STAGE_HEIGHT, 2)).toBeCloseTo(200)
        expect(visibleCellsAtUnitZoom(100, STAGE_HEIGHT, 0.5)).toBeCloseTo(100)
        expect(chooseLiveWindow(7400, 1597, 2048, true)).toEqual({ frameCells: 7400, windowCells: 1600, side: 1600 })
        const odd = chooseLiveWindow(7401, 1598, 2048, true)
        expect(odd.windowCells).toBe(1601)
        expect((odd.frameCells - odd.windowCells) / 2).toBe(2900)
        expect(chooseLiveWindow(7401, 8000, 2048, true).windowCells).toBe(7401)
    })

    it('limits slack at the art-resolution boundary without stepping the capped density', () => {
        expect(chooseLiveWindow(7400, 2048, 2048, false).windowCells).toBe(2048)
        expect(chooseLiveWindow(7401, 2047, 2048, false).windowCells).toBe(2047)
        const capped = chooseLiveWindow(7400, 2049, 2048, false)
        expect(capped.side).toBe(2048)
        expect(capped.side / capped.windowCells).toBeCloseTo(1, 2)
        const wider = chooseLiveWindow(7400, 4097, 2048, true)
        expect(wider.side / wider.windowCells).toBeCloseTo(0.5, 2)
    })

    it('holds a capped window through small zoom ticks, then refines on settle', () => {
        const cached = chooseLiveWindow(7400, 4000, 2048, false)
        expect(cached.windowCells).toBeGreaterThanOrEqual(4400)
        expect(cached.windowCells).toBeLessThanOrEqual(4800)
        expect(chooseLiveWindow(7400, 3900, 2048, false, cached)).toBe(cached)
        expect(chooseLiveWindow(7400, 3300, 2048, false, cached).windowCells).toBeLessThan(cached.windowCells)
        expect(chooseLiveWindow(7400, 3900, 2048, true, cached).windowCells).toBe(3902)
        expect(chooseLiveWindow(7400, 5000, 2048, false, cached).windowCells).toBeGreaterThanOrEqual(5000)
        expect(chooseLiveWindow(7400, 2048, 2048, false, cached).side).toBe(2048)
    })

    it('reuses an art-resolution picture and limits the saved blit to its coverage', () => {
        const cached = chooseLiveWindow(7400, 1598, 2048, true)
        expect(chooseLiveWindow(7400, 800, 2048, false, cached)).toBe(cached)
        expect(chooseLiveWindow(7400, 800, 2048, true, cached)).toBe(cached)
        expect(coveredZoom(cached, 6400, 2)).toBe(4)
        expect(coveredZoom(cached, 6400, 5)).toBe(5)
        expect(coveredZoom(chooseLiveWindow(7400, 7400, 2048, true), 6400, 0.5)).toBe(0.5)
    })
})

describe('live planet switches', () => {
    it('reuses materials without bringing back edited colors, lights, dither, look, hidden layers, or rings', () => {
        const cache = createPlanetCache()
        const name = PLANETS.evaporite.name
        const planet = createPlanet(name, 1, { ...DEFAULT_KNOBS, rings: [defaultRing()] })
        const fresh = createPlanet(name, 42)
        const layer = planet.group.children[0] as Mesh
        const material = layer.material
        const setDither = vi.spyOn(planet, 'setDither')
        const setLook = vi.spyOn(planet, 'setLook')
        planet.palette.randomize()
        planet.lights!.set([defaultLight([0.2, 0.3])])
        planet.setDither('bayer8')
        planet.setLook({ drama: 0.9, tintStrength: 0.8, highlight: 0.7 })
        planet.pixels.value = 256
        planet.rotation.value = 0.75
        planet.ring!.setRingHidden(true)
        planet.setLayerVisible(2, false)
        setDither.mockClear()
        setLook.mockClear()
        cache.retire(planet)
        const next = cache.take(name, 42, DEFAULT_KNOBS)
        expect(next).toBe(planet)
        expect(layer.material).toBe(material)
        expect(next.pixels.value).toBe(next.metadata.layers[0]!.pixels / next.metadata.layers[0]!.quadScale)
        expect(next.rotation.value).toBe(0)
        expect(setDither).toHaveBeenCalledWith(DEFAULT_DITHER)
        expect(setLook).toHaveBeenCalledWith(DEFAULT_LOOK)
        expect(next.palette.colors()).toEqual(fresh.palette.colors())
        expect(next.lights!.get()).toEqual(fresh.lights!.get())
        expect(next.group.children[2]!.visible).toBe(true)
        expect(next.ring!.present()).toBe(false)
        next.setKnobs({ ...DEFAULT_KNOBS, rings: [defaultRing()] })
        expect(next.ring!.shown()).toBe(true)
        next.dispose()
        fresh.dispose()
    })

    it('updates a cached preview only when shader-affecting knobs change', () => {
        const cache = createPlanetCache()
        const first = cache.preview(PLANETS.islands, 1, { ...DEFAULT_KNOBS, atmosphere: false })!
        expect(first.group.getObjectByName('Atmosphere')).toBeUndefined()
        const setKnobs = vi.spyOn(first, 'setKnobs')
        expect(cache.preview(PLANETS.islands, 1, { ...DEFAULT_KNOBS, atmosphere: false })).toBe(first)
        expect(setKnobs).not.toHaveBeenCalled()
        expect(cache.preview(PLANETS.islands, 1, { ...DEFAULT_KNOBS, atmosphere: true })).toBe(first)
        expect(setKnobs).toHaveBeenCalledOnce()
        expect(first.group.getObjectByName('Atmosphere')).toBeDefined()
        cache.clear()
    })

    it('refreshes LRU order on preview and never returns a disposed planet after eviction', () => {
        const cache = createPlanetCache()
        const first = cache.preview(PLANETS.islands, 1, DEFAULT_KNOBS)!
        const second = cache.preview(PLANETS.terranWet, 1, DEFAULT_KNOBS)!
        const firstDisposed = vi.spyOn(first, 'dispose')
        const secondDisposed = vi.spyOn(second, 'dispose')
        cache.preview(PLANETS.noAtmosphere, 1, DEFAULT_KNOBS)
        expect(cache.preview(PLANETS.islands, 2, { ...DEFAULT_KNOBS, atmosphere: true })).toBe(first)
        cache.retire(createPlanet(PLANETS.iceWorld.name, 1))
        expect(secondDisposed).toHaveBeenCalledOnce()
        expect(firstDisposed).not.toHaveBeenCalled()
        cache.clear()
    })

    it('catches a synchronous compileAsync throw in warm and restores renderer state', () => {
        const view = createLiveView(new PerspectiveCamera())
        const planet = createPlanet(PLANETS.islands.name, 1)
        const mesh = planet.ring!.warmMesh('bands')!
        let target: RenderTarget | null = null
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const renderer = {
            compileAsync: () => { throw new Error('sync boom') },
            depth: false,
            getRenderTarget: () => target,
            setRenderTarget: (next: RenderTarget | null) => { target = next },
        } as unknown as WebGPURenderer
        try {
            view.show(planet)
            expect(view.warm(renderer, mesh, true)).toBeNull()
            expect(mesh.visible).toBe(false)
            expect(target).toBeNull()
            expect(renderer.depth).toBe(false)
            expect(errorSpy).toHaveBeenCalledOnce()
        } finally {
            errorSpy.mockRestore()
            view.dispose()
        }
    })

    it('keeps previewing new types once visited worlds fill the cache, replacing old previews first', () => {
        const cache = createPlanetCache()
        const visited = [PLANETS.islands, PLANETS.terranWet, PLANETS.iceWorld].map(({ name }) => createPlanet(name, 1))
        const disposals = visited.map((planet) => vi.spyOn(planet, 'dispose'))
        visited.forEach(cache.retire)
        const preview = vi.spyOn(cache.preview(PLANETS.noAtmosphere, 1, DEFAULT_KNOBS)!, 'dispose')
        expect(disposals.map((dispose) => dispose.mock.calls.length)).toEqual([1, 0, 0])
        expect(cache.preview(PLANETS.evaporite, 1, DEFAULT_KNOBS)).toBeDefined()
        expect(preview).toHaveBeenCalledOnce()
        expect(disposals.map((dispose) => dispose.mock.calls.length)).toEqual([1, 0, 0])
        cache.clear()
    })

    it('evicts the oldest world and leaves checked-out materials alive on a cache clear', () => {
        const cache = createPlanetCache()
        const first = cache.preview(PLANETS.islands, 1, DEFAULT_KNOBS)!
        const second = createPlanet(PLANETS.terranWet.name, 1)
        const evicted = vi.spyOn(first, 'dispose')
        const kept = vi.spyOn(second, 'dispose')
        cache.retire(second)
        cache.retire(createPlanet(PLANETS.iceWorld.name, 1))
        cache.retire(createPlanet(PLANETS.noAtmosphere.name, 1))
        expect(evicted).toHaveBeenCalledOnce()
        expect(cache.take(second.metadata.name, 1, DEFAULT_KNOBS)).toBe(second)
        cache.clear()
        expect(kept).not.toHaveBeenCalled()
        second.dispose()
    })

    it('warms a hidden ring against the depth target and joins the build when it becomes visible', async () => {
        const view = createLiveView(new PerspectiveCamera())
        const planet = createPlanet(PLANETS.islands.name, 1)
        const mesh = planet.ring!.warmMesh('bands')!
        let finish!: () => void
        const wait = new Promise<void>((resolve) => { finish = resolve })
        let target: RenderTarget | null = null
        const compileAsync = vi.fn((object: Mesh) => {
            if (object !== mesh) return Promise.resolve()
            expect(target?.depthBuffer).toBe(true)
            expect(mesh.visible).toBe(true)
            return wait
        })
        const renderer = {
            compileAsync, depth: false, getRenderTarget: () => target,
            setRenderTarget: (next: RenderTarget | null) => { target = next },
        } as unknown as WebGPURenderer
        vi.stubGlobal('window', globalThis)
        try {
            view.show(planet)
            const warm = view.warm(renderer, mesh, true)
            expect(warm).not.toBeNull()
            expect(mesh.visible).toBe(false)
            expect(target).toBeNull()
            expect(renderer.depth).toBe(false)
            planet.setKnobs({ ...DEFAULT_KNOBS, rings: [defaultRing()] })
            const build = view.build(renderer)
            finish()
            await Promise.all([warm, build])
            await view.build(renderer)
            expect(compileAsync.mock.calls.filter(([object]) => object === mesh)).toHaveLength(1)
        } finally {
            finish()
            view.dispose()
            vi.unstubAllGlobals()
        }
    })

    it('retains the displayed planet’s shader resources until a replacement draws', async () => {
        const view = createLiveView(new PerspectiveCamera())
        const knobs = { ...DEFAULT_KNOBS, atmosphere: true }
        const islands = createPlanet(PLANETS.islands.name, 1, knobs)
        const lava = createPlanet(PLANETS.lavaWorld.name, 1, knobs)
        const evaporite = createPlanet(PLANETS.evaporite.name, 1, knobs)
        const disposeIslands = vi.spyOn(islands, 'dispose')
        let releaseLava = (): void => {}
        const held = new Promise<void>((resolve) => { releaseLava = resolve })
        const bodyTargets: RenderTarget[] = []
        let activeTarget: RenderTarget | null = null
        let failBody = false
        const renderer = {
            compileAsync: (mesh: Mesh) => mesh.parent === lava.group ? held : Promise.resolve(),
            setRenderTarget: (target: RenderTarget | null) => { activeTarget = target },
            setClearColor: () => {},
            render: () => {
                if (!activeTarget) return
                bodyTargets.push(activeTarget)
                if (failBody) throw new Error('Body render failed')
            },
        } as unknown as WebGPURenderer
        let lavaBuild: Promise<void> | undefined
        vi.stubGlobal('window', globalThis)
        try {
            view.show(islands)
            view.syncBody(2048, 800, 800, 8192)
            view.setZoom(8, 8, true)
            await view.build(renderer)
            expect(view.render(renderer)).toBe(true)

            const savedTarget = bodyTargets[0]!
            const savedSide = savedTarget.width
            view.setZoom(1, 1, true)
            islands.prepareFrame = () => { throw new Error('Auxiliary render failed') }
            expect(() => view.render(renderer)).toThrow('Auxiliary render failed')
            expect(savedTarget.width).toBe(savedSide)

            view.show(lava)
            lavaBuild = view.build(renderer)
            expect(view.render(renderer)).toBe(false)
            expect(view.presented()?.zoom).toBeGreaterThan(1)
            view.show(evaporite)
            await view.build(renderer)
            expect(view.presented()?.planet).toBe(islands)
            expect(disposeIslands).not.toHaveBeenCalled()

            expect(view.render(renderer)).toBe(true)
            expect(view.presented()?.planet).toBe(evaporite)
            expect(view.presented()?.zoom).toBeCloseTo(1)
            expect(disposeIslands).toHaveBeenCalledTimes(1)

            failBody = true
            expect(() => view.render(renderer)).toThrow('Body render failed')
            expect(view.presented()).toBeNull()
        } finally {
            releaseLava()
            await lavaBuild
            view.dispose()
            vi.unstubAllGlobals()
        }
    })
})
