/* Free of three.js, so the link codec can share it. Lengths are the host's radii at rest, before a star's pulse. */
import { createRng, deriveSeed } from '../../rng'
import { toHex, toLch, type Lch } from '../oklch'
import { DISK_STEEPEST, PALETTES, defaultRing, diskSpan, type DiskRing, type HostBody, type Swatches } from '../ring/spec'
import { RING_LIMITS, hundredths } from '../settings'
import { classOf } from '../star/classes'
import type { StarColors } from '../star/palettes'
import type { KindId } from '../star/spec'

/* A gas look starts inside the host's surface and never burns */
export const DISK_LOOKS = {
    cyclone: { label: 'Cyclone', gas: false },
    taffy: { label: 'Taffy', gas: false },
    rings: { label: 'Rings', gas: false },
    grandArms: { label: 'Grand Arms', gas: false },
    curls: { label: 'Curls', gas: false },
    marble: { label: 'Marble', gas: false },
    gas: { label: 'Gas', gas: true },
} as const satisfies Record<string, { readonly label: string, readonly gas: boolean }>
export type DiskLookId = keyof typeof DISK_LOOKS
export const DISK_LOOK_IDS = Object.keys(DISK_LOOKS) as DiskLookId[]
const DUST_LOOKS = DISK_LOOK_IDS.filter((id) => !DISK_LOOKS[id].gas)

export interface DiskKnobs {
    // Host radii
    readonly width: number
    readonly thickness: number
    readonly density: number
    readonly detail: number
    readonly arms: number
    readonly gaps: number
    readonly planets: number
    // Turns per loop at the middle of the disk
    readonly speed: number
    // Degrees from the equator, or from edge-on once Lock to Equator is off
    readonly pitch: number
}
export type DiskKnobId = keyof DiskKnobs
export const DISK_KNOBS: Readonly<Record<DiskKnobId, { readonly label: string, readonly range: readonly [number, number, number] }>> = {
    width: { label: 'Width', range: [0.3, 4, 0.01] },
    thickness: { label: 'Thickness', range: [0, 1, 0.01] },
    density: { label: 'Density', range: [0, 1, 0.01] },
    detail: { label: 'Detail', range: [0, 1, 0.01] },
    arms: { label: 'Arms', range: [0, 6, 1] },
    gaps: { label: 'Gaps', range: [0, 1, 0.01] },
    planets: { label: 'Planets', range: [0, 5, 1] },
    speed: { label: 'Speed', range: [-3, 3, 0.05] },
    pitch: { label: 'Pitch', range: [-90, 90, 1] },
}
export const DISK_KNOB_IDS = Object.keys(DISK_KNOBS) as DiskKnobId[]

export interface DiskDetails extends Pick<DiskKnobs, 'arms' | 'gaps' | 'planets'> { readonly look: DiskLookId }
// Turns per loop at full speed. A power of two, so a link keeps every speed exactly.
const FULL_TURNS = 4
export const diskKnobs = ({ width, thickness, density, detail, speed, pitch, disk: { arms, gaps, planets } }: DiskRing): DiskKnobs =>
    ({ width: 2 * width, thickness, density, detail, arms, gaps, planets, speed: FULL_TURNS * speed, pitch })
export const withDiskKnobs = (ring: DiskRing, change: Partial<DiskKnobs>, look = ring.disk.look): DiskRing => {
    const { width, speed, arms, gaps, planets, ...same } = { ...diskKnobs(ring), ...change }
    return { ...ring, ...same, width: width / 2, speed: speed / FULL_TURNS, disk: { look, arms, gaps, planets } }
}
/* Knobs and look still at `before`'s value move to `after`'s; edited ones stay */
export const followDisk = (ring: DiskRing, before: DiskRing, after: DiskRing): DiskRing => {
    const [held, was, next] = [diskKnobs(ring), diskKnobs(before), diskKnobs(after)]
    return withDiskKnobs(ring, Object.fromEntries(DISK_KNOB_IDS.flatMap((id) => held[id] === was[id] ? [[id, next[id]]] : [])),
        ring.disk.look === before.disk.look ? after.disk.look : ring.disk.look)
}

export const DISK_ODDS = { baby: 0.95, fastSpinner: 1, warmDwarf: 1 / 4, dwarf: 1 / 10 } as const
interface Classed { readonly kind: KindId, readonly kelvin: number, readonly luminosity: number }
export const diskOdds = ({ kind, kelvin, luminosity }: Classed): number => {
    if (kind === 'baby' || kind === 'fastSpinner') return DISK_ODDS[kind]
    if (kind === 'brownDwarf') return DISK_ODDS.dwarf
    // Mirrors classCorona's dwarf limit
    if (kind !== 'normal' || luminosity >= 0.3) return 0
    return /^[AF]/.test(classOf(kelvin, 'V')) ? DISK_ODDS.warmDwarf : DISK_ODDS.dwarf
}

/* Host radii. Real distances grow as T²; this compresses them in order. */
export const burnRadius = (kelvin: number): number => 1 + 0.25 * (kelvin / 2300) ** 0.62

export const MOST_LANES = 5
// Crests around the disk, per wave of `streaks` in kit.ts
export const WAVES = [5, 8, 13, 3] as const
/* Planet i orbits in lane i */
export interface Lane {
    readonly radius: number
    readonly half: number
    readonly open: boolean
    // Turns at phase 0, then whole laps per loop
    readonly start: number
    readonly laps: number
}
export interface Disk {
    readonly look: DiskLookId
    readonly gas: boolean
    readonly seed: number
    readonly knobs: DiskKnobs
    readonly inner: number
    readonly outer: number
    readonly lanes: readonly Lane[]
    readonly winding: number
    // Arm spacings per loop
    readonly armSteps: number
    // Each wave's start, in crests
    readonly waves: readonly number[]
}

const seedsDisk = (star: Classed & { readonly seed: number }): boolean => createRng(deriveSeed(star.seed, 60)).next() < diskOdds(star)
/* Pushes a seed's Tip away from edge-on, where the disk hides the star */
export const tipWithDisk = (star: Classed & { readonly seed: number }, tip: number): number => {
    if (!seedsDisk(star)) return tip
    return Math.round(offEdge(tip, star.kind === 'baby' ? 22 : 12))
}
export const offEdge = (tip: number, least = 12): number => (tip < 0 ? -1 : 1) * (least + Math.abs(tip) * 0.6)

export const wearsDisk = (star: Classed & { readonly seed: number }, preset: { readonly disk?: boolean | DiskLookId } | null): boolean =>
    preset ? Boolean(preset.disk ?? (star.kind === 'baby' || star.kind === 'fastSpinner')) : seedsDisk(star)

interface Wearer {
    readonly kind?: KindId
    readonly look?: DiskLookId
    // Planets only: a star's Disk wears the star's palette
    readonly colors?: Swatches
}
export const seededDisk = (seed: number, { kind = 'normal', look: wanted, colors }: Wearer = {}): DiskRing => {
    const stream = (salt: number) => createRng(deriveSeed(seed, salt)).next
    const look = wanted ?? (kind === 'fastSpinner' ? 'gas' : DUST_LOOKS[Math.floor(stream(66)() * DUST_LOOKS.length)]!)
    const { gas } = DISK_LOOKS[look]
    const roll = stream(61)
    const between = (low: number, high: number): number => low + (high - low) * roll()
    const thick = kind === 'baby'
    const seeded: DiskKnobs = {
        width: gas ? between(1, 1.6) : thick ? between(1.9, 2.5) : between(1.3, 2.2),
        thickness: gas ? between(0.05, 0.1) : thick ? between(0.45, 0.7) : between(0.12, 0.35),
        density: gas ? between(0.4, 0.6) : thick ? between(0.55, 0.75) : between(0.4, 0.65),
        detail: between(0.35, 0.7),
        arms: gas ? 1 + Math.floor(between(0, 2)) : 2 + Math.floor(between(0, 3)),
        gaps: gas ? 0 : between(0.35, 0.75),
        planets: gas ? 0 : Math.floor(between(thick ? 1 : 0, 5)),
        speed: standingSpeed(gas),
        pitch: gas ? 0 : Math.round(between(-6, 6)),
    }
    const [, most] = RING_LIMITS.seed
    return withDiskKnobs({
        ...defaultRing(), style: 'disk', distance: colors ? hundredths(0.1 + 0.2 * stream(67)()) : 0, colors: colors ?? PALETTES.sand,
        // A typed star seed can pass the most that a ring holds
        seed: seed > most ? deriveSeed(seed, 60) % (most + 1) : seed, disk: { look, arms: 0, gaps: 0, planets: 0 },
    }, Object.fromEntries(DISK_KNOB_IDS.map((id) => {
        const { range: [low, high, step] } = DISK_KNOBS[id]
        return [id, Math.min(high, Math.max(low, Number((Math.round(seeded[id] / step) * step).toFixed(3))))]
    })))
}
/* Turns per loop */
export const standingSpeed = (gas: boolean): number => (gas ? 2 : 1)

/* Star radii at rest, past the widest that the star gets */
export const dustRim = (widest: number): number => widest + 0.08
/* Dust clears the star's widest, and gas starts inside its deepest dent. `swell` is the share the pulse adds. */
export const diskRims = (kelvin: number, outline: number, swell: number): NonNullable<HostBody['rims']> =>
    ({ dust: Math.max(burnRadius(kelvin), dustRim((1 + outline) * (1 + swell))), gas: (1 - outline) * (1 - swell) * 0.9 })

/* At least one for any rate but 0, so nothing that should move stands still */
const wholeSteps = (rate: number): number => (rate === 0 ? 0 : Math.max(1, Math.round(rate)))

export const diskOf = (ring: DiskRing, host: Pick<HostBody, 'rims' | 'pace'>): Disk => {
    const stream = (salt: number) => createRng(deriveSeed(ring.seed, salt)).next
    const knobs = diskKnobs(host.pace === undefined ? ring : { ...ring, speed: ring.speed * host.pace })
    const { inner, outer } = diskSpan(ring, host)
    const middle = (inner + outer) / 2
    const place = stream(62)
    const slots = Array.from({ length: MOST_LANES }, (_, i) => ({ share: (i + 0.75 + 0.5 * place()) / (MOST_LANES + 1), rank: place(), wide: place(), start: place() }))
        .sort((a, b) => a.rank - b.rank)
    const bare = place() < 0.5 ? 1 : 2
    const lanes = slots.map(({ share, wide, start }, i): Lane => {
        const radius = inner + share * (outer - inner)
        return {
            radius, start, half: knobs.gaps * (0.05 + 0.04 * wide) * (outer - inner), open: knobs.gaps > 0 && i < Math.max(knobs.planets, bare),
            // Kepler
            laps: wholeSteps(Math.abs(knobs.speed) * (middle / radius) ** 1.5),
        }
    })
    const wave = stream(65)
    const { look } = ring.disk
    return {
        look, gas: DISK_LOOKS[look].gas, seed: deriveSeed(ring.seed, 63), knobs, inner, outer, lanes, waves: WAVES.map(() => wave()),
        winding: 0.55 + 0.3 * stream(64)(), armSteps: wholeSteps(Math.abs(knobs.speed) * knobs.arms),
    }
}

/* Half the disk's height per radius, with enough to show a flat disk edge-on */
export const slopeOf = ({ knobs, inner }: Disk, pixels: number): number => Math.max(knobs.thickness * DISK_STEEPEST, 1.2 / pixels / inner)

export const DISK_STEPS = 8
/* Hottest first, each step darker than the last */
export const diskColors = (colors: StarColors): readonly string[] => {
    const [white, bright, , , , , core, inner, middle, outer] = colors.map(toLch) as unknown as Lch[]
    const between: Lch = [(outer![0] + core![0]) / 2, (outer![1] + core![1]) / 2, outer![2]]
    let last = 2
    return [white!, bright!, inner!, middle!, outer!, between, core!, [core![0] * 0.62, core![1] * 0.8, core![2]] as Lch].map(([light, chroma, hue]) => {
        last = Math.max(0.05, Math.min(light, last - 0.045))
        return toHex([last, chroma, hue])
    })
}
