import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLoading, LOADING_COPY } from './loading'

const FIXTURE_COPY = {
    start: 'start',
    first: 'first',
    fallback: 'fallback',
    planet: 'planet',
    asteroid: 'asteroid',
    classic: 'classic',
    bands: 'bands',
    dust: 'dust',
    braid: 'braid',
    rubble: 'rubble',
    broken: 'broken',
    ice: 'ice',
    disk: 'disk',
    shadow: 'shadow',
    slow: 'slow',
}

describe('stage loading messages', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('starts immediately and cancels the startup hint when the first picture arrives', () => {
        const draw = vi.fn()
        const loading = createLoading(draw, FIXTURE_COPY)
        expect(draw).toHaveBeenCalledWith(true, FIXTURE_COPY.start)
        loading.show('first')
        loading.show('fallback')
        expect(draw).toHaveBeenLastCalledWith(true, FIXTURE_COPY.fallback)
        loading.show(null)
        vi.advanceTimersByTime(6000)
        expect(draw).toHaveBeenCalledTimes(4)
        expect(draw).toHaveBeenLastCalledWith(false, '')
    })

    it('suppresses fast builds and keeps the timer running across repeated frames', () => {
        const draw = vi.fn()
        const loading = createLoading(draw, FIXTURE_COPY)
        loading.show(null)
        draw.mockClear()
        loading.show('bands')
        vi.advanceTimersByTime(350)
        loading.show('ice')
        vi.advanceTimersByTime(399)
        expect(draw).not.toHaveBeenCalled()
        loading.show('ice')
        vi.advanceTimersByTime(1)
        expect(draw).toHaveBeenCalledWith(false, FIXTURE_COPY.ice)
        vi.advanceTimersByTime(4599)
        expect(draw).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1)
        expect(draw).toHaveBeenLastCalledWith(false, FIXTURE_COPY.ice + '\n' + FIXTURE_COPY.slow)
        loading.show('shadow')
        expect(draw).toHaveBeenLastCalledWith(false, FIXTURE_COPY.shadow)
        loading.dispose()
        expect(vi.getTimerCount()).toBe(0)
    })

    it('picks an alternate on the next visible build and keeps the line when adding the hint', () => {
        const draw = vi.fn()
        const loading = createLoading(draw, { ...FIXTURE_COPY, planet: ['A', 'B'] })
        loading.show(null)
        loading.show('planet')
        vi.advanceTimersByTime(400)
        const first = draw.mock.lastCall![1]
        vi.advanceTimersByTime(4600)
        expect(draw).toHaveBeenLastCalledWith(false, first + '\n' + FIXTURE_COPY.slow)
        loading.show(null)
        loading.show('planet')
        vi.advanceTimersByTime(400)
        expect(draw).toHaveBeenLastCalledWith(false, first === 'A' ? 'B' : 'A')
        loading.dispose()
    })

    it('keeps every LOADING_COPY entry trimmed and avoids back-to-back repeats for pools', () => {
        const keys = Object.keys(FIXTURE_COPY) as (keyof typeof LOADING_COPY)[]
        expect(Object.keys(LOADING_COPY).sort()).toEqual([...keys].sort())
        for (const key of keys) {
            const value = LOADING_COPY[key]
            const entries = typeof value === 'string' ? [value] : value
            expect(entries.length).toBeGreaterThan(0)
            for (const entry of entries) {
                expect(entry.length).toBeGreaterThan(0)
                expect(entry.trim()).toBe(entry)
            }
        }
        for (const key of keys) {
            if (key === 'slow') continue
            const value = LOADING_COPY[key]
            if (typeof value === 'string' || value.length < 2) continue
            const draw = vi.fn()
            const loading = createLoading(draw)
            let previous: string | null = null
            for (let i = 0; i < 20; i += 1) {
                loading.show(null)
                loading.show(key)
                vi.advanceTimersByTime(400)
                const shown = draw.mock.lastCall![1] as string
                expect(value).toContain(shown)
                expect(shown).not.toBe(previous)
                previous = shown
            }
            loading.dispose()
        }
    })
})
