import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
import { DEFAULT_LOOK, createLightRig, defaultLight, standIn, writeLightRig, type DitherMode, type LightSource } from './lightRig'

const written = (lights: readonly LightSource[], dither: DitherMode = 'bayer4') => {
    const rig = createLightRig()
    writeLightRig(rig, lights, DEFAULT_LOOK, dither)
    return rig
}

describe('light rig', () => {
    it('leaves distance and color alone for one default light', () => {
        const rig = written([defaultLight([-0.25, 0.1])])
        expect(rig.slots[0]!.place.value.toArray()).toEqual([0.25, 0.6, 1, 1])
        expect(rig.single.value.toArray().map(Math.abs)).toEqual([1, 1, 1, 0])
    })

    it('packs working lights first and drops those that are off, black, or at zero', () => {
        const light = defaultLight([0.2, 0])
        const rig = written([{ ...light, on: false }, { ...light, color: '#000000' }, { ...light, intensity: 2 }])
        expect(rig.slots.map((slot) => slot.place.value.z)).toEqual([2, 0, 0])
    })

    it('stands in for a far light on the reach, dimming from 1 at it', () => {
        for (const position of [[0.85, 0], [0, -0.85], [0.6, -0.6], [-0.2134, 0.1987]] as const) {
            expect(standIn(defaultLight(position))).toEqual({ at: position, dim: 1 })
            expect(written([defaultLight(position)]).slots[0]!.place.value.toArray()).toEqual([position[0] + 0.5, position[1] + 0.5, 1, 1])
        }
        const edge = standIn(defaultLight([0.8501, 0]))
        expect(edge.at[0]).toBeCloseTo(0.85, 12)
        expect(edge.dim).toBeCloseTo(1, 3)
        for (const position of [[3, -4], [-1000, 1000]] as const) {
            const { at, dim } = standIn({ ...defaultLight(position), falloff: 2 })
            expect(Math.hypot(...at)).toBeCloseTo(0.85, 12)
            expect(at[0] * position[1]).toBeCloseTo(at[1] * position[0], 12)
            expect(dim).toBeCloseTo((0.85 / Math.hypot(...position)) ** 2, 12)
            expect(dim).toBeGreaterThan(0)
            expect(standIn({ ...defaultLight(position), falloff: 0 }).dim).toBe(1)
        }
    })

    it('ignores focus while dither is off', () => {
        const soft = [{ ...defaultLight([0.2, 0]), focus: 100 }]
        expect(written(soft).slots[0]!.color.value.w).toBe(1)
        expect(written(soft, 'off').slots[0]!.color.value.w).toBe(0)
    })
})
