import { PerspectiveCamera, type Mesh, type RenderTarget, type WebGPURenderer } from 'three/webgpu'
import { describe, expect, it, vi } from 'vitest'

import { STAGE_HEIGHT, bodyFrameCells, bodyFrameExtent, canonicalFrameSize } from './export/layout'
import { createLiveView } from './liveView'
import { chooseLiveWindow, chooseScreenWindow, coveredZoom, liveTargetSide, visibleCellsAtUnitZoom } from './liveWindow'
import { createPlanet } from './tsl/registry'
import { DEFAULT_KNOBS } from './tsl/settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from './tsl/values'

describe('live body target', () => {
    it('uses the export frame exactly for every type, so live and exported pixels line up', () => {
        for (const type of Object.keys(PLANETS) as PlanetTypeId[]) {
            for (const pixels of [12, 100, 137]) {
                expect(liveTargetSide(bodyFrameCells(PLANETS[type], pixels), 2048)).toBe(canonicalFrameSize(type, pixels))
            }
        }
    })

    it('frames at least every layer quad, one texel per art pixel', () => {
        for (const metadata of Object.values<PlanetValues>(PLANETS)) {
            // Reach-framed bodies size by what they draw; the quad is only an upper bound.
            if (metadata.reachFrame) continue
            const largest = Math.max(...metadata.layers.map((layer) => layer.quadScale))
            expect(bodyFrameExtent(metadata, 100)).toBeGreaterThanOrEqual(largest)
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
