import { describe, expect, it } from 'vitest'
import { easeOut, steppedCircle, themeSweeper, type SweepHost } from './themeSweep'

const flush = () => new Promise((done) => setTimeout(done))

function fakePage(opts: { api?: boolean; reduced?: boolean; button?: boolean } = {}) {
    const log: string[] = []
    const transitions: { end(): void; skip(): void }[] = []
    let theme = 'dark'
    let reduced = opts.reduced ?? false
    const host: SweepHost<string> = {
        apply(id) {
            theme = id
            log.push(`apply ${id}`)
        },
        startViewTransition() {
            if (opts.api === false) return undefined
            return (update) => {
                log.push(`snapshot ${theme}`)
                let end!: () => void
                const finished = new Promise<void>((done) => (end = done))
                // Real browsers run the update a frame after the old picture is taken
                queueMicrotask(update)
                transitions.push({ end, skip: end })
                return { finished }
            }
        },
        reducedMotion: () => reduced,
        begin() {
            log.push('begin')
            return opts.button ?? true
        },
        end() {
            log.push('end')
        },
    }
    return {
        host,
        log,
        theme: () => theme,
        sweeps: () => transitions.length,
        finish: async (i: number) => {
            transitions[i]!.end()
            await flush()
        },
        setReduced: (on: boolean) => (reduced = on),
    }
}

describe('theme sweep', () => {
    it('sweeps the new theme in over a snapshot of the old one', async () => {
        const page = fakePage()
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'juno-60' })
        await flush()
        expect(page.log).toEqual(['begin', 'snapshot dark', 'apply juno-60'])
        await page.finish(0)
        expect(page.log.at(-1)).toBe('end')
        expect(page.theme()).toBe('juno-60')
    })

    it('switches at once without the View Transitions API', () => {
        const page = fakePage({ api: false })
        themeSweeper(page.host).sweep({ from: 'dark', to: 'juno-60' })
        expect(page.log).toEqual(['apply juno-60'])
    })

    it('switches at once under reduced motion, checked at the moment of the swap', async () => {
        const page = fakePage({ reduced: true })
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'oled' })
        expect(page.log).toEqual(['apply oled'])
        page.setReduced(false)
        sweeper.sweep({ from: 'oled', to: 'light' })
        await flush()
        expect(page.sweeps()).toBe(1)
    })

    it('holds a commit made mid-sweep until the running sweep finishes, then sweeps from there', async () => {
        const page = fakePage()
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'light' })
        await flush()
        sweeper.sweep({ from: 'light', to: 'oled' })
        await flush()
        expect(page.sweeps()).toBe(1)
        expect(page.theme()).toBe('light')
        await page.finish(0)
        expect(page.sweeps()).toBe(2)
        expect(page.log.slice(-4)).toEqual(['end', 'begin', 'snapshot light', 'apply oled'])
        await page.finish(1)
        expect(page.theme()).toBe('oled')
    })

    it('runs only the newest of several commits made mid-sweep, and lands on the last one clicked', async () => {
        const page = fakePage()
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'light' })
        sweeper.sweep({ from: 'light', to: 'oled' })
        sweeper.sweep({ from: 'oled', to: 'juno-60' })
        sweeper.sweep({ from: 'juno-60', to: 'walnut-tape' })
        await page.finish(0)
        await page.finish(1)
        expect(page.sweeps()).toBe(2)
        expect(page.log.filter((line) => line.startsWith('apply oled') || line.startsWith('apply juno-60'))).toEqual([])
        expect(page.log.filter((line) => line.startsWith('snapshot'))).toEqual(['snapshot dark', 'snapshot light'])
        expect(page.theme()).toBe('walnut-tape')
    })

    it('plays no second sweep when the queued clicks come back to the theme that the first one lands on', async () => {
        const page = fakePage()
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'light' })
        sweeper.sweep({ from: 'light', to: 'oled' })
        sweeper.sweep({ from: 'oled', to: 'light' })
        await page.finish(0)
        expect(page.sweeps()).toBe(1)
        expect(page.theme()).toBe('light')
    })

    it('never cuts a running sweep short: the next one starts only after it ends', async () => {
        const page = fakePage()
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'light' })
        sweeper.sweep({ from: 'light', to: 'oled' })
        await flush()
        const ends = page.log.filter((line) => line === 'end').length
        expect(ends).toBe(0)
        expect(page.log.filter((line) => line.startsWith('snapshot'))).toEqual(['snapshot dark'])
    })

    it('still lands the theme when the browser fails the transition before the update runs', async () => {
        const page = fakePage()
        page.host.startViewTransition = () => () => ({ finished: Promise.reject(new Error('skipped')) })
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'phosphor-lab' })
        await flush()
        expect(page.theme()).toBe('phosphor-lab')
        expect(page.log.at(-1)).toBe('end')
    })

    it('still lands the theme when the update itself throws', async () => {
        const page = fakePage()
        const apply = page.host.apply
        let failOnce = true
        page.host.apply = (id) => {
            if (id === 'cotillion' && failOnce) {
                failOnce = false
                throw new Error('apply failed')
            }
            apply(id)
        }
        // Browsers reject finished when the update callback throws
        page.host.startViewTransition = () => (update) => ({ finished: Promise.resolve().then(update) })
        const sweeper = themeSweeper(page.host)
        sweeper.sweep({ from: 'dark', to: 'cotillion' })
        await flush()
        expect(page.theme()).toBe('cotillion')
        expect(page.log.at(-1)).toBe('end')
    })

    it('switches at once when there is no theme button to sweep from', () => {
        const page = fakePage({ button: false })
        themeSweeper(page.host).sweep({ from: 'dark', to: 'light' })
        expect(page.theme()).toBe('light')
    })

    it('draws the circle with stairs on the 8 px grid around the button', () => {
        const points = steppedCircle(100, 100, 40, 400, 300).slice(8, -1).split(', ').map((pair) => pair.split(' ').map(parseFloat))
        expect(points.length).toBeGreaterThan(8)
        for (const [x, y] of points) {
            expect(Math.abs((x! - 100) % 8)).toBe(0)
            expect(Math.abs((y! - 100) % 8)).toBe(0)
            expect(Math.hypot(x! - 100, y! - 100)).toBeLessThan(40 + 12)
        }
    })

    it('walks the outline with only straight steps, never a slant', () => {
        const points = steppedCircle(200, 150, 90, 400, 300).slice(8, -1).split(', ').map((pair) => pair.split(' ').map(parseFloat))
        for (const [index, [x, y]] of points.entries()) {
            const [nx, ny] = points[(index + 1) % points.length]!
            expect(x === nx || y === ny).toBe(true)
        }
    })

    it('keeps the stairs inside the view however far the circle reaches', () => {
        const points = steppedCircle(10, 10, 5000, 400, 300).slice(8, -1).split(', ')
        expect(points.length).toBeLessThan(400)
    })

    it('eases out like CSS', () => {
        expect(easeOut(0)).toBeCloseTo(0, 5)
        expect(easeOut(1)).toBeCloseTo(1, 5)
        expect(easeOut(0.5)).toBeGreaterThan(0.6)
    })
})
