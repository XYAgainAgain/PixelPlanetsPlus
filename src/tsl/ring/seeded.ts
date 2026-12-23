/* Free of three.js, so the link codec can share it. */
import { createRng, deriveSeed } from '../../rng'
import { toLch } from '../oklch'
import { seededGiant } from '../planets/gasGiantSpec'
import { MAX_RINGS, RING_LIMITS, hundredths } from '../settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../values'
import {
    CURVED_KEYS, CURVES, HOST_RADIUS, MATCH_PLANET_SPEED, RING_UNITS, isRocky, outerEdge, ringFrameCells, ringsFit, seededRingColors,
    type CurvedKey, type RingSpec, type StyleId,
} from './spec'

type Template = Pick<RingSpec, Exclude<CurvedKey, 'speed'> | 'pitch'>
const TEMPLATES: Record<StyleId, readonly Template[]> = {
    classic: [{ distance: 0.238, width: 0.843, thickness: 0, density: 0.5, scale: 0.0714, detail: 0.5, pitch: 10 }],
    bands: [
        { distance: 0.22, width: 0.85, thickness: 0, density: 0.6, scale: 0.07, detail: 0.5, pitch: 17 },
        { distance: 0.2, width: 0.95, thickness: 0, density: 0.62, scale: 0.075, detail: 0.55, pitch: 27 },
        { distance: 0.45, width: 0.28, thickness: 0, density: 0.45, scale: 0.05, detail: 0.5, pitch: 8 },
    ],
    dust: [{ distance: 0.16, width: 0.7, thickness: 0, density: 0.5, scale: 0.12, detail: 0.6, pitch: 14 }],
    braid: [{ distance: 0.25, width: 0.5, thickness: 0.3, density: 0.6, scale: 0.09, detail: 0.35, pitch: 20 }],
    rubble: [{ distance: 0.3, width: 0.7, thickness: 0.12, density: 0.34, scale: 0.13, detail: 0.7, pitch: 22 }],
    broken: [{ distance: 0.3, width: 0.5, thickness: 0.06, density: 0.8, scale: 0.2, detail: 0.75, pitch: 26 }],
    ice: [
        { distance: 0.22, width: 0.4, thickness: 0, density: 0.6, scale: 0.05, detail: 0.7, pitch: 20 },
        { distance: 0.25, width: 0.75, thickness: 0, density: 0.5, scale: 0.06, detail: 0.75, pitch: 24 },
    ],
}

type Odds = Readonly<Record<StyleId, number>>
const GIANT_ODDS: Odds = { classic: 5, bands: 5, ice: 4, braid: 3, dust: 2, rubble: 1, broken: 1 }
const ICY_ODDS: Odds = { ice: 8, bands: 2, dust: 2, classic: 1, braid: 1, rubble: 1, broken: 1 }
const ROCKY_ODDS: Odds = { rubble: 5, broken: 4, dust: 4, bands: 1, classic: 1, braid: 1, ice: 1 }
const MIXED_ODDS: Odds = { bands: 3, dust: 3, classic: 2, ice: 2, rubble: 2, broken: 2, braid: 2 }
const STYLE_ODDS: Partial<Record<PlanetTypeId, Odds>> = {
    gasGiant1: GIANT_ODDS, legacyGasGiant: GIANT_ODDS, legacyRingedGasGiant: GIANT_ODDS,
    iceWorld: ICY_ODDS, noAtmosphere: ROCKY_ODDS, lavaWorld: ROCKY_ODDS, terranDry: ROCKY_ODDS,
}
// Shares of a ringed Gas Giant's seeds, except CROSSED: a share of the sets with two or more rings
const TWO_RINGS = 1 / 4
const THREE_RINGS = 1 / 12
const CROSSED = 1 / 6
// Share of any other host's seeds
const RINGED = 1 / 8

export const SEEDED_FIT = { pixels: 2048, cells: 8192 } as const
// Slider positions a seeded value may stray from its template's
const SPREAD: Record<Exclude<CurvedKey, 'speed'>, number> = { distance: 70, width: 80, thickness: 40, density: 90, scale: 70, detail: 140 }

const pickStyle = (odds: Odds, roll: number): StyleId => {
    const styles = Object.entries(odds) as [StyleId, number][]
    let left = roll * styles.reduce((sum, [, weight]) => sum + weight, 0)
    return (styles.find(([, weight]) => (left -= weight) < 0) ?? styles[0]!)[0]
}

// Blue to cyan, in OKLCH degrees
const isIcy = ([, light]: RingSpec['colors']): boolean => {
    const [, , hue] = toLch(light)
    return hue > 180 && hue < 285
}

/* Narrowed until the frame fits the texture ceiling at the most Pixels */
const fitted = (ring: RingSpec): RingSpec => {
    let width = CURVES.width.place(ring.width)
    while (width > 10 && ringFrameCells({ ...ring, width: CURVES.width.read(width) }, SEEDED_FIT.pixels) > SEEDED_FIT.cells) width -= 10
    return { ...ring, width: CURVES.width.read(width) }
}

/* `index` is the ring's place in the planet's set, which shares one set of colors.
   `kept` is the ring being rerolled: a ring locked to the equator keeps its pitch, which the lock may leave to the planet. */
export const seededRing = (
    seed: number, index: number, palette: readonly string[], type: PlanetTypeId, kept?: Pick<RingSpec, 'equatorial' | 'pitch' | 'on' | 'shadow'>,
): RingSpec => {
    const rng = createRng(deriveSeed(index === 0 ? seed : deriveSeed(seed, 81 + index), 81)).next
    const style = pickStyle(STYLE_ODDS[type] ?? MIXED_ODDS, rng())
    const template = TEMPLATES[style][Math.floor(rng() * TEMPLATES[style].length)]!
    const near = (key: CurvedKey, value: number, spread: number): number => {
        const [low, high] = [CURVES[key].place(RING_LIMITS[key][0]), CURVES[key].place(RING_LIMITS[key][1])]
        return CURVES[key].read(Math.min(high, Math.max(low, CURVES[key].place(value) + Math.round((rng() * 2 - 1) * spread))))
    }
    const curved = Object.fromEntries(CURVED_KEYS.filter((key) => key !== 'speed')
        .map((key) => [key, near(key, template[key], template[key] === 0 ? 0 : SPREAD[key])])) as Record<Exclude<CurvedKey, 'speed'>, number>
    const speed = near('speed', MATCH_PLANET_SPEED, 80)
    const thick = rng() < 0.2 ? CURVES.thickness.read(Math.round(150 + 200 * rng())) : 0
    const roll = Math.round(((rng() < 0.5 ? -1 : 1) * (8 + 40 * rng()) + 360) % 360)
    const pitch = Math.round(6 + 24 * rng())
    const equatorial = kept?.equatorial ?? true
    const colors = seededRingColors(seed, palette)
    const sharpness = rng()
    return fitted({
        ...curved, style, thickness: curved.thickness || thick, on: kept?.on ?? true, shadow: kept?.shadow ?? true, equatorial,
        shape: isRocky(style) ? hundredths(isIcy(colors) ? 0.55 + 0.45 * sharpness : 0.05 + 0.5 * sharpness) : 0,
        speed: equatorial ? MATCH_PLANET_SPEED : speed,
        roll: equatorial ? 0 : roll, pitch: equatorial ? kept?.pitch ?? template.pitch : pitch,
        seed: Math.floor(rng() * (RING_LIMITS.seed[1] + 1)), colors,
    })
}

const ringCount = (type: PlanetTypeId, seed: number): number => {
    const { ringHost = false, legacy = false }: PlanetValues = PLANETS[type]
    if (!ringHost || legacy) return 0
    const roll = createRng(deriveSeed(seed, 85)).next()
    if (type !== 'gasGiant1') return roll < RINGED ? 1 : 0
    if (!seededGiant(seed).ringed) return 0
    return Math.min(MAX_RINGS, roll < THREE_RINGS ? 3 : roll < THREE_RINGS + TWO_RINGS ? 2 : 1)
}

/* Inside out. Legacy types get none, so they open as their originals. */
export const seededRings = (type: PlanetTypeId, seed: number, palette: readonly string[]): readonly RingSpec[] => {
    const count = ringCount(type, seed)
    const rolled = Array.from({ length: count }, (_, index) => seededRing(seed, index, palette, type))
    if (count < 2) return rolled
    const rng = createRng(deriveSeed(seed, 86)).next
    const host = { radius: HOST_RADIUS, pixels: SEEDED_FIT.pixels }
    const places = rolled.map(() => ({ gap: 0.05 + 0.1 * rng(), share: (0.7 + 0.5 * rng()) * 0.9 / count }))
    const nested = (squeeze: number): RingSpec[] => rolled.reduce<RingSpec[]>((inside, ring, index) => {
        const last = inside.at(-1)
        const from = last ? outerEdge(last, host) - HOST_RADIUS + places[index]!.gap * squeeze : Math.min(ring.distance, 0.25)
        return [...inside, {
            ...ring, thickness: Math.min(ring.thickness, 0.15), distance: Math.ceil(from * RING_UNITS) / RING_UNITS,
            scale: Math.min(ring.scale, CURVES.scale.read(CURVES.scale.place(0.1))),
            width: CURVES.width.read(CURVES.width.place(places[index]!.share * squeeze)),
        }]
    }, [])
    let squeeze = 1
    while (squeeze > 0.3 && !ringsFit(nested(squeeze), SEEDED_FIT.pixels, SEEDED_FIT.cells)) squeeze -= 0.1
    const rings = nested(squeeze)
    if (rng() < CROSSED) {
        const outer = rings.at(-1)!
        const way = rng() < 0.5 ? -1 : 1
        rings[rings.length - 1] = { ...outer, equatorial: false, roll: Math.round(way * (15 + 30 * rng()) + 360) % 360, pitch: Math.round(20 + 30 * rng()) }
    }
    return rings
}
