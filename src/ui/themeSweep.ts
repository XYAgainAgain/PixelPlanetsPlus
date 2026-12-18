interface SweepStep<T> {
    from: T
    to: T
}

export interface SweepHost<T> {
    apply: (id: T) => void
    /* Looked up on every swap; absent without View Transitions */
    startViewTransition: () => ((update: () => void) => { finished: Promise<unknown> }) | undefined
    reducedMotion: () => boolean
    /* Aims the circle and marks the root for the sweep's CSS; false with no button to sweep from */
    begin: () => boolean
    end: () => void
}

export interface ThemeSweeper<T> {
    /* Sweeps now, or after the running sweep when one is playing; a newer waiting step replaces an older one. */
    sweep: (step: SweepStep<T>) => void
}

export const themeSweeper = <T>(host: SweepHost<T>): ThemeSweeper<T> => {
    let running: SweepStep<T> | null = null
    let waiting: SweepStep<T> | null = null

    const run = (step: SweepStep<T>): void => {
        const start = host.reducedMotion() ? undefined : host.startViewTransition()
        if (!start || step.from === step.to || !host.begin()) return host.apply(step.to)
        running = step
        let updated = false
        const finish = (): void => {
            try {
                if (!updated) host.apply(step.to)
            } finally {
                host.end()
                running = null
                const next = waiting
                waiting = null
                if (next) run(next)
            }
        }
        try {
            start(() => {
                host.apply(step.to)
                updated = true
            }).finished.then(finish, finish)
        } catch {
            finish()
        }
    }

    return {
        sweep(step) {
            if (!running) return run(step)
            // Chained onto a step that never ran, it keeps that step's start, so a round trip plays no sweep
            waiting = waiting && step.from === waiting.to ? { ...step, from: waiting.from } : step
        },
    }
}

// 420 ms ease-out; FRAMES samples it at about 60 fps
const SWEEP_MS = 420
const FRAMES = 26
const STEP = 8

// CSS ease-out, cubic-bezier(0, 0, 0.58, 1)
export const easeOut = (time: number): number => {
    const curve = (t: number, a: number, b: number): number => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3
    let low = 0
    let high = 1
    for (let pass = 0; pass < 32; pass++) {
        const mid = (low + high) / 2
        if (curve(mid, 0, 0.58) < time) low = mid
        else high = mid
    }
    return curve((low + high) / 2, 0, 1)
}

/* clip-path polygon with whole STEP-px stairs, clamped to the view */
export const steppedCircle = (x: number, y: number, radius: number, width: number, height: number, step = STEP): string => {
    const right: [number, number][] = []
    const left: [number, number][] = []
    const bands = Math.ceil(radius / step)
    const clampX = (value: number): number => Math.min(width + step, Math.max(-step, value))
    const clampY = (value: number): number => Math.min(height + step, Math.max(-step, value))
    for (let band = -bands; band < bands; band++) {
        const top = band * step
        const middle = top + step / 2
        const half = Math.abs(middle) < radius ? Math.round(Math.sqrt(radius ** 2 - middle ** 2) / step) * step : 0
        const rows = [clampY(y + top), clampY(y + top + step)]
        right.push([clampX(x + half), rows[0]!], [clampX(x + half), rows[1]!])
        left.push([clampX(x - half), rows[0]!], [clampX(x - half), rows[1]!])
    }
    const points = [...right, ...left.reverse()].filter((point, index, all) => {
        const previous = all[index - 1]
        return !previous || previous[0] !== point[0] || previous[1] !== point[1]
    })
    if (points.length < 3) return `polygon(${x}px ${y}px, ${x}px ${y}px, ${x}px ${y}px)`
    return `polygon(${points.map(([px, py]) => `${px}px ${py}px`).join(', ')})`
}

/* `origin` is read fresh each time because a queued step runs later */
export const pageSweepHost = <T>(apply: (id: T) => void, origin: () => Element | null): SweepHost<T> => {
    let aim: { x: number, y: number, reach: number } | null = null
    const animate = (): void => {
        if (!aim) return
        const { x, y, reach } = aim
        // Each frame holds: blending two stair outlines point by point slants the stairs
        const frames = Array.from({ length: FRAMES }, (_, frame) => ({
            clipPath: steppedCircle(x, y, reach * easeOut(frame / (FRAMES - 1)), innerWidth, innerHeight),
            easing: 'step-end',
        }))
        try {
            document.documentElement.animate(frames, { duration: SWEEP_MS, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' })
        } catch { /* the theme still lands, unanimated */ }
    }
    return {
        apply,
        startViewTransition() {
            if (typeof document.startViewTransition !== 'function') return undefined
            return (update) => {
                const transition = document.startViewTransition(update)
                transition.ready.then(animate, () => {})
                return transition
            }
        },
        reducedMotion: () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
        begin() {
            const button = origin()
            if (!button?.isConnected) return false
            const box = button.getBoundingClientRect()
            const x = box.left + box.width / 2
            const y = box.top + box.height / 2
            const reach = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))) + STEP
            const root = document.documentElement
            root.style.setProperty('--sweep-x', `${x}px`)
            root.style.setProperty('--sweep-y', `${y}px`)
            root.dataset['themeSweep'] = ''
            aim = { x, y, reach }
            return true
        },
        end() {
            delete document.documentElement.dataset['themeSweep']
            aim = null
        },
    }
}
