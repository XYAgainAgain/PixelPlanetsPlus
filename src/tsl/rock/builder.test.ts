import type { afterEach as afterEachFunction, beforeEach as beforeEachFunction, describe as describeFunction, expect as expectFunction, it as itFunction, vi as viType } from 'vitest'

declare const afterEach: typeof afterEachFunction
declare const beforeEach: typeof beforeEachFunction
declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
declare const vi: typeof viType
import { openRockClient, type RockClient } from './builder'
import type { BuiltRock } from './mesh'
import type { RockRequest } from './rock.worker'

const rock = {} as BuiltRock
const spec = (seed: number) => ({ seed, scale: 1, detail: 0 })

class FakeWorker {
    static opened: FakeWorker[] = []
    onmessage: (event: { data: unknown }) => void = () => {}
    onerror: (event: { message: string }) => void = () => {}
    asked: RockRequest[] = []
    stopped = false
    constructor() { FakeWorker.opened.push(this) }
    postMessage(request: RockRequest): void { this.asked.push(request) }
    terminate(): void { this.stopped = true }
    answer(): void { this.onmessage({ data: { id: this.asked.at(-1)?.id, rock } }) }
}

describe('rock builder', () => {
    let open: RockClient[] = []
    const client = () => {
        const seeds: number[] = []
        const opened = openRockClient((_, { seed }) => { seeds.push(seed) }, () => {})
        open.push(opened)
        return { ...opened, seeds }
    }
    const seedsAsked = (): number[][] => FakeWorker.opened.map(({ asked }) => asked.map((request) => request.spec.seed))

    beforeEach(() => {
        FakeWorker.opened = []
        vi.stubGlobal('Worker', FakeWorker)
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
        for (const each of open) each.close()
        open = []
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        vi.useRealTimers()
    })

    it('stops the worker of a canceled preview, so the next export starts at once', () => {
        const live = client()
        live.request(spec(1))
        FakeWorker.opened[0]!.answer()
        const preview = client()
        preview.request(spec(2))
        preview.close()
        const exported = client()
        exported.request(spec(3))
        FakeWorker.opened[1]!.answer()
        expect(seedsAsked()).toEqual([[1, 2], [3]])
        expect(FakeWorker.opened[0]!.stopped).toBe(true)
        expect([live.seeds, preview.seeds, exported.seeds]).toEqual([[1], [], [3]])
    })

    it('keeps a build that another client still waits for', () => {
        const preview = client()
        const exported = client()
        preview.request(spec(2))
        exported.request(spec(2))
        preview.close()
        FakeWorker.opened[0]!.answer()
        expect([seedsAsked(), exported.seeds]).toEqual([[[2]], [2]])
    })

    it('retries a failed rock once in a fresh worker, then builds it here, and tries workers again for the next one', { timeout: 30_000 }, async () => {
        const live = client()
        live.request(spec(1))
        FakeWorker.opened[0]!.onerror({ message: 'dead' })
        FakeWorker.opened[1]!.onerror({ message: 'dead' })
        await vi.waitFor(() => { expect(live.seeds).toEqual([1]) }, 20_000)
        live.request(spec(2))
        FakeWorker.opened[2]!.answer()
        expect([seedsAsked(), live.seeds]).toEqual([[[1], [1], [2]], [1, 2]])
    })

    it('never retries a silent rock that nobody wants', () => {
        vi.useFakeTimers()
        const live = client()
        live.request(spec(1))
        live.request(spec(2))
        vi.advanceTimersByTime(20_000)
        expect(seedsAsked()).toEqual([[1], [2]])
    })
})
