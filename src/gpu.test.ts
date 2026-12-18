import type { WebGPURenderer } from 'three/webgpu'
import type { describe as describeFunction, expect as expectFunction, it as itFunction, vi as viObject } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
declare const vi: typeof viObject

import { buildFailed, clampTextureLimit, completePipelines, FIREFOX_WEBGPU_FLOOR, routeBackend, TEXTURE_CEILING, watchGpuErrors } from './gpu'

describe('texture ceiling', () => {
    it('caps any real device limit at 8192', () => {
        expect(TEXTURE_CEILING).toBe(8192)
        expect(clampTextureLimit(8192)).toBe(8192)
        expect(clampTextureLimit(16384)).toBe(8192)
        expect(clampTextureLimit(32768)).toBe(8192)
    })

    it('keeps a smaller device limit as is', () => {
        expect(clampTextureLimit(4096)).toBe(4096)
        expect(clampTextureLimit(2048.9)).toBe(2048)
    })

    it('falls back to the WebGL2 guaranteed minimum when nothing readable is reported', () => {
        for (const value of [undefined, null, Number.NaN, 0, -1, '8192']) expect(clampTextureLimit(value)).toBe(2048)
    })
})

describe('backend routing', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
    const firefox = (major: number): string => `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${major}.0) Gecko/20100101 Firefox/${major}.0`

    it('keeps Firefox below the floor on WebGL2 and lets 155+ try WebGPU', () => {
        expect(routeBackend('', firefox(153)).backend).toBe('webgl')
        expect(routeBackend('', firefox(154)).backend).toBe('webgl')
        expect(routeBackend('', firefox(FIREFOX_WEBGPU_FLOOR)).backend).toBe('webgpu')
        expect(routeBackend('', firefox(156)).backend).toBe('webgpu')
        expect(routeBackend('', chrome).backend).toBe('webgpu')
    })

    it('lets ?backend= override the version floor both ways', () => {
        expect(routeBackend('?backend=webgpu', firefox(153)).backend).toBe('webgpu')
        expect(routeBackend('?backend=webgl', firefox(156)).backend).toBe('webgl')
        expect(routeBackend('?backend=webgl', chrome).backend).toBe('webgl')
        expect(routeBackend('?backend=nonsense', firefox(153)).backend).toBe('webgl')
    })
})

describe('pipeline completion', () => {
    // Mirrors three r186: WebGPU sets the pipeline before its error scope reports, and WebGL without parallel compile links inline.
    const fakeRenderer = (works: boolean, webgl = false) => {
        const data: { pipeline?: object, error?: boolean, programGPU?: object } = {}
        const handle = {}
        let built = false
        let finish = (): void => {}
        const pipelines = {
            getForRender: (_renderObject: object, promises: Promise<unknown>[] | null = null): object => {
                if (built) return handle
                built = true
                if (webgl) {
                    data.programGPU = {}
                    data.pipeline = data.programGPU
                } else if (promises) {
                    data.pipeline = {}
                    promises.push(new Promise<void>((resolve) => {
                        finish = () => {
                            if (!works) data.error = true
                            resolve()
                        }
                    }))
                }
                return handle
            },
            isReady: (_renderObject: object): boolean => data.pipeline !== undefined,
        }
        const backend = {
            createRenderPipeline: vi.fn((_renderObject: object, promises: Promise<unknown>[] | null) => {
                promises?.push(Promise.resolve().then(() => { data.pipeline = {} }))
            }),
            get: () => data,
            gl: webgl ? { LINK_STATUS: 0x8B82, getProgramParameter: () => works } : undefined,
        }
        const renderer = { _pipelines: pipelines, backend } as unknown as WebGPURenderer
        return { renderer, pipelines, backend, finish: () => { finish() } }
    }
    const compile = (pipelines: { getForRender: (renderObject: object, promises: Promise<unknown>[]) => object }, renderObject: object) => {
        const promises: Promise<unknown>[] = []
        pipelines.getForRender(renderObject, promises)
        return Promise.all(promises)
    }

    it('reports a failed build by the time the compile settles, and never finishes or draws it', async () => {
        const { renderer, pipelines, backend, finish } = fakeRenderer(false)
        completePipelines(renderer)
        const layer = { material: {} }
        const compiled = compile(pipelines, layer)
        finish()
        await compiled
        expect(buildFailed(renderer, layer.material)).toBe(true)
        pipelines.getForRender(layer, null)
        expect(backend.createRenderPipeline).not.toHaveBeenCalled()
        expect(pipelines.isReady(layer)).toBe(false)
    })

    it('gives a material that arrives before the error scope reports the same verdict', async () => {
        for (const works of [true, false]) {
            const { renderer, pipelines, finish } = fakeRenderer(works)
            completePipelines(renderer)
            const first = { material: {} }
            const second = { material: {} }
            const compiles = [compile(pipelines, first), compile(pipelines, second)]
            finish()
            await Promise.all(compiles)
            expect([buildFailed(renderer, first.material), buildFailed(renderer, second.material)]).toEqual([!works, !works])
        }
    })

    it('catches a WebGL program that failed to link inline', async () => {
        const { renderer, pipelines } = fakeRenderer(false, true)
        completePipelines(renderer)
        const layer = { material: {} }
        await compile(pipelines, layer)
        expect(buildFailed(renderer, layer.material)).toBe(true)
        expect(pipelines.isReady(layer)).toBe(false)
    })

    it('rebuilds a failed WebGPU pipeline once for a fresh material', async () => {
        const { renderer, pipelines, backend, finish } = fakeRenderer(false)
        completePipelines(renderer)
        const failed = compile(pipelines, { material: {} })
        finish()
        await failed
        const fresh = { material: {} }
        await compile(pipelines, fresh)
        expect(backend.createRenderPipeline).toHaveBeenCalledTimes(1)
        expect(buildFailed(renderer, fresh.material)).toBe(false)
        expect(pipelines.isReady(fresh)).toBe(true)
    })

    it('leaves three alone when its internals moved', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const renderer = { backend: {} } as unknown as WebGPURenderer
        expect(() => { completePipelines(renderer) }).not.toThrow()
        expect(buildFailed(renderer, {})).toBe(false)
        warn.mockRestore()
    })
})

describe('frame error scopes', () => {
    const fakeDevice = (filters: readonly string[]) => {
        const stack: { filter: string, error: { message: string } | null }[] = []
        return {
            pushErrorScope: (filter: string) => {
                if (!filters.includes(filter)) throw new TypeError(`unknown filter ${filter}`)
                stack.push({ filter, error: null })
            },
            popErrorScope: () => Promise.resolve(stack.pop()!.error),
            raise: (filter: string, message: string) => {
                const scope = [...stack].reverse().find((entry) => entry.filter === filter)
                if (scope) scope.error ??= { message }
            },
            depth: () => stack.length,
        }
    }
    const watch = (device: object | undefined) => watchGpuErrors({ backend: { device } } as unknown as WebGPURenderer)

    it('reports validation and internal errors, and nothing for a clean frame', async () => {
        for (const filter of ['validation', 'internal', null]) {
            const device = fakeDevice(['validation', 'internal'])
            const close = watch(device)
            if (filter) device.raise(filter, `${filter} failure`)
            const settled = close()
            expect(device.depth()).toBe(0)
            expect(await settled).toBe(filter && `${filter} failure`)
        }
    })

    it('skips a filter the device does not know, and resolves null without a device', async () => {
        const device = fakeDevice(['validation'])
        const close = watch(device)
        device.raise('validation', 'broken')
        const settled = close()
        expect(device.depth()).toBe(0)
        expect(await settled).toBe('broken')
        expect(await watch(undefined)()).toBeNull()
    })
})
