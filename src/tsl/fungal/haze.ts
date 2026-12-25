import { Group } from 'three/webgpu'
import { createRng, deriveSeed } from '../../rng'
import type { UF } from '../common'
import { createTallAir, type AtmosphereUniforms } from '../layers/atmosphereLayer'
import { SLOTS } from '../planets/fungalPalette'
import { GRAIN, createGrains, createTones } from './grains'
import type { FungalUniforms } from './ground'
import { createShell } from './shell'
import { EAST, FROM, WIND_AXIS, WIND_LAPS, plus, scaled } from './wind'

const SPECKS = 420
/* Planet radii from the middle to the murk, under the Spore Clouds */
const MURK = 1.1

interface Speck {
    readonly lon: number
    readonly lat: number
    readonly high: number
    readonly laps: number
    readonly sway: number
    readonly size: number
}
const specksOf = (seed: number): Speck[] => {
    const { next } = createRng(deriveSeed(seed, 106))
    return Array.from({ length: SPECKS }, () => ({
        lon: next() * 2 * Math.PI, lat: Math.asin(2 * next() - 1), high: 1.04 + 0.17 * next(),
        // One lap would hang still over a planet that turns once
        laps: WIND_LAPS + (next() < 0.3 ? 1 : 0), sway: next() * 2 * Math.PI, size: 0.3 + 0.7 * next(),
    }))
}

/* The atmosphere with the Spore Haze inside it */
export const createHaze = (air: AtmosphereUniforms, u: FungalUniforms, range: UF, hexAt: (slot: number) => string) => {
    const tones = createTones(hexAt)
    const specks = createGrains(u, range, tones, SPECKS)
    const murk = createShell(u, range, tones, MURK, 51)
    // After the Spore Clouds, before the rings
    const object = Object.assign(new Group(), { renderOrder: 1003 }).add(createTallAir(air, range), murk.mesh, specks.mesh)
    let [grown, painted] = [NaN, '']
    let field: Speck[] = []
    return {
        object,
        update: (seed: number, haze: number): void => {
            const paint = hexAt(SLOTS.cap) + hexAt(SLOTS.afterglow)
            if (paint !== painted) tones.recolor()
            if (seed !== grown) field = specksOf(seed)
            ;[grown, painted] = [seed, paint]
            murk.cover.value = 0.11 + 0.64 * haze
            murk.update(haze > 0)
            specks.begin()
            // Fewer on a small planet, where each fills a whole pixel
            const shown = SPECKS * haze ** 0.6 * Math.min(1, 0.35 + u.pixels.value / 400)
            const time = u.phase.value * 2 * Math.PI
            for (const { lon, lat, high, laps, sway, size } of field.slice(0, Math.round(shown))) {
                const around = lon + laps * time
                const tall = lat + 0.05 * Math.sin(2 * time + sway)
                const [x, y, z] = plus(scaled(plus(scaled(FROM, Math.cos(around)), EAST, Math.sin(around)), Math.cos(tall)), WIND_AXIS, Math.sin(tall))
                const up = high + 0.025 * Math.sin(3 * time + sway)
                specks.add(x * up, y * up, z * up, x, y, z, sway < 2 ? GRAIN.nightSpark : GRAIN.speck, size)
            }
            specks.end()
        },
    }
}
