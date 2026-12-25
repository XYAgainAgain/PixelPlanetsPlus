/* Free of three.js, so the link codec can share it */
import { createRng, deriveSeed } from '../../rng'
import { followDisk, seededDisk, type DiskLookId } from '../disk/spec'
import { toLch } from '../oklch'
import { seededGiant } from '../planets/gasGiantSpec'
import { MAX_RINGS, RING_LIMITS, hundredths, isStarType, type StarTypeId } from '../settings'
import { modelOf, isBodysDisk, type AnyChoice } from '../star/family'
import { PLANETS, type PlanetTypeId, type PlanetValues } from '../values'
import {
    CURVED_KEYS, CURVES, HOST_RADIUS, MATCH_PLANET_SPEED, RING_UNITS, isDisk, isRocky, outerEdge, ringFrameCells, ringsFit, sameRing, seededRingColors,
    type CurvedKey, type DiskRing, type RingSpec, type StyleId as AnyStyle,
} from './spec'

type StyleId = Exclude<AnyStyle, 'disk'>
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
// A White Dwarf's Disk is rolled apart, at SEED_ODDS in ../deadStar/spec.ts
const DEBRIS_ODDS: Odds = { rubble: 2, broken: 1, dust: 1, bands: 0, classic: 0, braid: 0, ice: 0 }
const MIXED_ODDS: Odds = { bands: 3, dust: 3, classic: 2, ice: 2, rubble: 2, broken: 2, braid: 2 }
const STYLE_ODDS: Partial<Record<PlanetTypeId, Odds>> = {
    gasGiant1: GIANT_ODDS, legacyGasGiant: GIANT_ODDS, legacyRingedGasGiant: GIANT_ODDS,
    iceWorld: ICY_ODDS, noAtmosphere: ROCKY_ODDS, lavaWorld: ROCKY_ODDS, terranDry: ROCKY_ODDS, deadStar: DEBRIS_ODDS,
}
// Shares of a ringed Gas Giant's seeds; CROSSED is of its sets with two or more rings
const TWO_RINGS = 1 / 4
const THREE_RINGS = 1 / 12
const CROSSED = 1 / 6
// Share of ringed seeds on any host but the Gas Giant
const RINGED = 1 / 8
const RINGED_FUNGAL = 3 / 16

export const SEEDED_FIT = { pixels: 2048, cells: 8192 } as const
// Slider positions a value may stray from its template's
const SPREAD: Record<Exclude<CurvedKey, 'speed'>, number> = { distance: 70, width: 80, thickness: 40, density: 90, scale: 70, detail: 140 }

const pickStyle = (odds: Odds, roll: number): StyleId => {
    const styles = Object.entries(odds) as [StyleId, number][]
    let left = roll * styles.reduce((sum, [, weight]) => sum + weight, 0)
    return (styles.find(([, weight]) => (left -= weight) < 0) ?? styles[0]!)[0]
}

// Cyan to blue, in OKLCH degrees
const isIcy = ([, light]: RingSpec['colors']): boolean => {
    const [, , hue] = toLch(light)
    return hue > 180 && hue < 285
}

const fitted = (ring: RingSpec): RingSpec => {
    let width = CURVES.width.place(ring.width)
    while (width > 10 && ringFrameCells({ ...ring, width: CURVES.width.read(width) }, SEEDED_FIT.pixels) > SEEDED_FIT.cells) width -= 10
    return { ...ring, width: CURVES.width.read(width) }
}

/* `index` is the ring's place in the planet's set. A `kept` equatorial ring keeps its stored pitch. */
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
    if (type !== 'gasGiant1') return roll < (type === 'fungal' ? RINGED_FUNGAL : RINGED) ? 1 : 0
    if (!seededGiant(seed).ringed) return 0
    return Math.min(MAX_RINGS, roll < THREE_RINGS ? 3 : roll < THREE_RINGS + TWO_RINGS ? 2 : 1)
}

/* A tip near 0 shrinks such a ring to a hairline; a star model sets the Tip for its Disk */
export const ridesEquator = (type: PlanetTypeId, rings: readonly RingSpec[]): boolean =>
    rings.some((ring) => ring.equatorial && !isBodysDisk(type, ring))

/* The seed's Disk, whether or not the seed puts one on */
export const standingDisk = (type: PlanetTypeId, seed: number, palette: readonly string[], choice?: AnyChoice, look?: DiskLookId): DiskRing =>
    isStarType(type) ? modelOf(type).disk(seed, choice, look) : seededDisk(seed, { colors: seededRingColors(seed, palette), ...(look && { look }) })

interface Worn { readonly choice: AnyChoice, readonly palette: readonly string[] }
interface Hold {
    readonly tip?: number
    readonly touched?: (ring: RingSpec) => boolean
    readonly locked?: (ring: RingSpec) => boolean
}
/* Only the seed's untouched ring and a Disk's unmoved values follow a class change */
export const followStarRings = (type: StarTypeId, seed: number, from: Worn, to: Worn, rings: readonly RingSpec[], { tip, touched = () => false, locked = () => false }: Hold = {}): readonly RingSpec[] => {
    const model = modelOf(type)
    const [before, after] = [from, to].map(({ palette, choice }) => model.rings(seed, palette, choice)[0])
    const own = rings.find((ring) => !touched(ring) && !locked(ring) && isSeedsRing(ring, type, seed, from.palette, from.choice, tip))
    const others = rings.filter((ring) => ring !== own)
    // Rings from one seed can overlap, but a Disk fits around any; `rerolled` in ../../main.ts mirrors this
    const coming = after && (isDisk(after) ? !others.some(isDisk) : !others.length || rings[0] === own) ? after : undefined
    const stays = own && coming && isDisk(own) === isDisk(coming)
    const instead = stays ? isDisk(own) ? own : { ...own, colors: coming.colors } : coming
    const next = !before && coming && rings.length < MAX_RINGS ? [...rings, coming]
        : own && instead !== own ? rings.flatMap((ring) => ring !== own ? [ring] : instead ? [instead] : []) : rings
    const disk = next.find((ring) => isDisk(ring) && !locked(ring))
    if (!disk || !isDisk(disk)) return next
    const diskOf = ({ choice }: Worn, look?: DiskLookId): DiskRing => model.disk(seed, choice, look)
    const look = disk.disk.look === diskOf(from).disk.look ? undefined : disk.disk.look
    const followed = followDisk(disk, diskOf(from, look), diskOf(to, look))
    return sameRing(followed, disk) ? next : next.map((ring) => ring === disk ? followed : ring)
}

/* Inside out. Legacy types get none, so they open as their originals. */
export const seededRings = (type: PlanetTypeId, seed: number, palette: readonly string[], choice?: AnyChoice): readonly RingSpec[] => {
    if (isStarType(type)) return modelOf(type).rings(seed, palette, choice)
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

// One icy, one not: all that seededRing reads from a palette besides colors
const EITHER_SHAPE = [['#00aaff'], ['#ff8800']] as const
/* What the seed's rings can look like after palette edits */
export const seedsRingSets = (type: PlanetTypeId, seed: number, palette: readonly string[], choice?: AnyChoice): readonly (readonly RingSpec[])[] => {
    const colors = seededRingColors(seed, palette)
    return EITHER_SHAPE.map((rolledFrom) => seededRings(type, seed, rolledFrom, choice).map((ring) => isDisk(ring) ? ring : { ...ring, colors }))
}
export const isSeedsRing = (ring: RingSpec, type: PlanetTypeId, seed: number, palette: readonly string[], choice?: AnyChoice, tip?: number): boolean =>
    seedsRingSets(type, seed, palette, choice).some((set) => set.some((standing) => sameRing(ring, standing, { tip })))
