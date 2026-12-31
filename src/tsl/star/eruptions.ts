// Seconds
export const ERUPTION = 7
// Seconds the oldest takes to fade when slots run out, and when a click waits
export const FADE = 0.8
export const RUSH = 0.25

interface Run {
    clock: number
    // 0–1, gone at 1
    fade: number
    // Per second
    fading: number
    readonly born: number
}

/* The last slot is room for the oldest to fade out early */
export const createEruptions = <Place>(slots: number, launch: (at: Place, slot: number) => void) => {
    const runs: (Run | null)[] = Array.from({ length: slots }, () => null)
    const waiting: Place[] = []
    let count = 0

    const fadeOldest = (many: number, seconds: number): void => {
        const oldest = runs.filter((run) => run !== null).sort((a, b) => a.born - b.born)
        for (const run of oldest.slice(0, many)) run.fading = Math.max(run.fading, 1 / seconds)
    }
    const start = (at: Place, slot: number): void => {
        count += 1
        runs[slot] = { clock: 0.0001, fade: 0, fading: 0, born: count }
        launch(at, slot)
        if (!runs.includes(null)) fadeOldest(1, FADE)
    }
    return {
        erupt: (at: Place): void => {
            const free = runs.indexOf(null)
            if (free >= 0) { start(at, free); return }
            // Past one wait per slot, the newest click replaces the last in line
            if (waiting.length === slots) waiting.pop()
            waiting.push(at)
            fadeOldest(waiting.length, RUSH)
        },
        advance: (seconds: number): void => {
            runs.forEach((run, slot) => {
                if (!run) return
                run.clock += seconds / ERUPTION
                run.fade += run.fading * seconds
                if (run.clock >= 1 || run.fade >= 1) runs[slot] = null
            })
            while (waiting.length && runs.includes(null)) start(waiting.shift()!, runs.indexOf(null))
        },
        /* 0–1 per slot, or −1 when idle */
        clocks: (): number[] => runs.map((run) => run?.clock ?? -1),
        fades: (): number[] => runs.map((run) => run?.fade ?? 0),
        running: (): boolean => runs.some((run) => run !== null),
        reset: (): void => { runs.fill(null); waiting.length = 0 },
    }
}
