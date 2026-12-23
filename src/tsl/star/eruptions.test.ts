import { expect, test } from 'vitest'
import { ERUPTION, FADE, RUSH, createEruptions } from './eruptions'

const FRAME = 1 / 60
const play = (times: readonly number[], frames: number) => {
    const started: string[] = []
    const eruptions = createEruptions<string>(6, (at) => { started.push(at) })
    const look = () => { const fades = eruptions.fades(); return eruptions.clocks().map((clock, slot) => ({ clock, fade: fades[slot]! })) }
    let before = look()
    let [quickest, steepest, dimmest, most] = [0, 0, 1, 0]
    for (let frame = 0; frame < frames; frame += 1) {
        times.forEach((time, i) => { if (Math.round(time / FRAME) === frame) eruptions.erupt(`#${i}`) })
        before = before.map((slot, i) => (slot.clock < 0 ? look()[i]! : slot))
        eruptions.advance(FRAME)
        const now = look()
        now.forEach(({ clock, fade }, i) => {
            const old = before[i]!
            if (old.clock < 0) return
            if (clock < old.clock) dimmest = Math.min(dimmest, Math.max(old.clock, old.fade))
            else { quickest = Math.max(quickest, clock - old.clock); steepest = Math.max(steepest, fade - old.fade) }
        })
        most = Math.max(most, now.filter(({ clock }) => clock >= 0).length)
        before = now
    }
    return { started, quickest, steepest, dimmest, most, after: before.map(({ clock }) => clock) }
}

test('five run in full, and the sixth fades the oldest at its normal pace', () => {
    const eruptions = createEruptions<number>(6, () => {})
    for (let i = 0; i < 5; i += 1) { eruptions.erupt(i); eruptions.advance(0.5) }
    const clocks = eruptions.clocks()
    expect(eruptions.fades()).toEqual([0, 0, 0, 0, 0, 0])
    eruptions.erupt(5)
    eruptions.advance(FADE / 2)
    eruptions.clocks().slice(0, 5).forEach((clock, i) => { expect(clock).toBeCloseTo(clocks[i]! + FADE / 2 / ERUPTION) })
    expect(eruptions.fades()[0]).toBeCloseTo(0.5)
    expect(eruptions.fades().slice(1)).toEqual([0, 0, 0, 0, 0])
    eruptions.advance(FADE / 2 + 0.01)
    expect(eruptions.clocks()[0]).toBe(-1)
})
test.each([
    ['twelve in two seconds', Array.from({ length: 12 }, (_, i) => i / 6)],
    ['one a second for ten seconds', Array.from({ length: 10 }, (_, i) => i)],
    ['six at once, then six more', Array.from({ length: 12 }, (_, i) => (i < 6 ? 0 : 0.1))],
])('nothing vanishes with %s', (_, times) => {
    const { started, quickest, steepest, dimmest, most, after } = play(times, 60 * 20)
    expect(started).toEqual(times.map((_, i) => `#${i}`))
    expect(dimmest).toBeGreaterThan(0.9)
    expect(quickest).toBeCloseTo(FRAME / ERUPTION)
    expect(steepest).toBeLessThanOrEqual(FRAME / RUSH + 1e-9)
    expect(most).toBe(6)
    expect(after.every((clock) => clock === -1)).toBe(true)
})
test('a flood of clicks keeps the last one and frees every slot', () => {
    const { started, dimmest, after } = play(Array.from({ length: 60 }, (_, i) => i / 60), 60 * 20)
    expect(started.at(-1)).toBe('#59')
    expect(dimmest).toBeGreaterThan(0.9)
    expect(after.every((clock) => clock === -1)).toBe(true)
})
