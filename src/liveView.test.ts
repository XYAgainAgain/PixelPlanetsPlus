import { PerspectiveCamera, type Mesh, type WebGPURenderer } from 'three/webgpu'
import { describe, expect, it, vi } from 'vitest'

import { bodyFrameCells, bodyFrameExtent, canonicalFrameSize } from './export/layout'
import { createLiveView, liveTargetSide } from './liveView'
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
        const renderer = {
            compileAsync: (mesh: Mesh) => mesh.parent === lava.group ? held : Promise.resolve(),
            setRenderTarget: () => {},
            setClearColor: () => {},
            render: () => {},
        } as unknown as WebGPURenderer
        let lavaBuild: Promise<void> | undefined
        vi.stubGlobal('window', globalThis)
        try {
            view.show(islands)
            await view.build(renderer)
            expect(view.render(renderer)).toBe(true)

            view.show(lava)
            lavaBuild = view.build(renderer)
            expect(view.render(renderer)).toBe(false)
            view.show(evaporite)
            await view.build(renderer)
            expect(view.presented()?.planet).toBe(islands)
            expect(disposeIslands).not.toHaveBeenCalled()

            expect(view.render(renderer)).toBe(true)
            expect(view.presented()?.planet).toBe(evaporite)
            expect(disposeIslands).toHaveBeenCalledTimes(1)
        } finally {
            releaseLava()
            await lavaBuild
            view.dispose()
            vi.unstubAllGlobals()
        }
    })
})
