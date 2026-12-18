import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
import { DEFAULT_LOOK, createLightRig, defaultLight, writeLightRig, type DitherMode, type LightSource } from './lightRig'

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

    it('ignores focus while dither is off', () => {
        const soft = [{ ...defaultLight([0.2, 0]), focus: 100 }]
        expect(written(soft).slots[0]!.color.value.w).toBe(1)
        expect(written(soft, 'off').slots[0]!.color.value.w).toBe(0)
    })
})
