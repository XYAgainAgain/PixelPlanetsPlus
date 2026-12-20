/* Free of three.js, so the link codec can share it. */
import { createRng, deriveSeed } from '../../rng'
import { MATCH_PLANET_SPEED, PALETTES as RING_PALETTES, defaultRing, seededRing, standingRing, type RingSpec } from '../ring/spec'
import { KNOB_LIMITS, defaultLight, type LightSource } from '../settings'

/* Shares run 0–1. Scale, Detail, and Cover are the shared knobs. */
export interface GasKnobs {
    // Pole to pole
    readonly bands: number
    // 0 is clouds alone, 1 is bands alone
    readonly banding: number
    // 0 is razor-flat band edges, 1 lets every swirl pull them along
    readonly curl: number
    // 0 is round puffs, 1 is long threads
    readonly streaks: number
    readonly swirls: number
    // 1 is about a fifth of the planet across
    readonly swirlSize: number
    // 0 is soft steps of color, 1 is cloud tops cut out over a dark deep
    readonly contrast: number
    readonly haze: number
    // 0 is no storm
    readonly storm: number
    // Degrees; longitude 0 faces the viewer when a loop starts
    readonly stormLat: number
    readonly stormLon: number
    readonly ovals: number
    readonly pole: number
    // 0 is round, else 3–8
    readonly poleSides: number
}

// Min, max, and slider step
export const GAS_RANGES = {
    bands: [2, 24, 1], banding: [0, 1, 0.01], curl: [0, 1, 0.01], streaks: [0, 1, 0.01], swirls: [0, 1, 0.01], swirlSize: [0.3, 2, 0.05],
    contrast: [0, 1, 0.01], haze: [0, 1, 0.01], storm: [0, 1, 0.01], stormLat: [-60, 60, 1], stormLon: [-180, 180, 1], ovals: [0, 1, 0.01],
    pole: [0, 1, 0.01], poleSides: [0, 8, 1],
} as const satisfies Record<keyof GasKnobs, readonly [number, number, number]>
export type GasKey = keyof GasKnobs
// Links store the knobs in this order: add new ones at the end.
export const GAS_KEYS = Object.keys(GAS_RANGES) as GasKey[]

/* Link steps per unit */
export const GAS_UNITS: Readonly<Record<GasKey, number>> = {
    bands: 1, banding: 100, curl: 100, streaks: 100, swirls: 100, swirlSize: 100, contrast: 100, haze: 100, storm: 100,
    stormLat: 1, stormLon: 1, ovals: 100, pole: 100, poleSides: 1,
}

// One or two sides would divide by zero in the cap's shape.
export const isPoleSides = (sides: number): boolean => sides === 0 || (Number.isInteger(sides) && sides >= 3 && sides <= 8)

/* To link precision, inside the range; + 0 drops a negative zero */
export const snapGas = (key: GasKey, value: number): number => {
    const [low, high] = GAS_RANGES[key]
    return Math.min(high, Math.max(low, Math.round(value * GAS_UNITS[key]) / GAS_UNITS[key])) + 0
}

const gasFrom = (part: Partial<GasKnobs>): GasKnobs => ({
    bands: 9, banding: 0.6, curl: 0.5, streaks: 0.5, swirls: 0.5, swirlSize: 1, contrast: 0.2, haze: 0,
    storm: 0, stormLat: -22, stormLon: -20, ovals: 0, pole: 0, poleSides: 0, ...part,
})

export const sameGas = (a: GasKnobs, b: GasKnobs): boolean => GAS_KEYS.every((key) => a[key] === b[key])

export type Colors = readonly [string, string, string, string, string, string, string, string]

export const GAS_PALETTES = {
    amber: ['#f0b541', '#cf752b', '#ab5130', '#7d3833', '#3b2027', '#21181b', '#ffe9a8', '#e0603a'],
    sand: ['#eec39a', '#d9a066', '#8f563b', '#663931', '#45283c', '#222034', '#e0714a', '#a03c32'],
    rust: ['#f7e3c3', '#e3b483', '#bf7a4d', '#8a4a35', '#50303a', '#262033', '#f08a5c', '#b23f35'],
    glacier: ['#dcfbf2', '#a3e6e1', '#63bccb', '#3c83a8', '#2d4d7d', '#1e2547', '#ffffff', '#7fa8e8'],
    cobalt: ['#cfe4ff', '#8db8ff', '#5482ec', '#3a53bd', '#2c327c', '#1c1b42', '#f4f7ff', '#7d6ff0'],
    rose: ['#ffe3dc', '#ffb3b5', '#e57898', '#a94d80', '#63346b', '#2b1f45', '#fff0b8', '#ff9d6e'],
    absinthe: ['#f2ffc2', '#c6e86c', '#82b84a', '#477d4b', '#27504f', '#152a3a', '#ffd166', '#e07a3f'],
    ember: ['#ffe08a', '#ff9d45', '#e0492f', '#8e2436', '#42182f', '#190f22', '#fff6d0', '#ffb84d'],
    plum: ['#f6e6ff', '#cfaaf0', '#9a70cf', '#69479b', '#41306b', '#211b3d', '#ffc2dd', '#e0628f'],
} as const satisfies Record<string, Colors>
export type GasPaletteId = keyof typeof GAS_PALETTES

// Brightness and saturation from cloud top to night, so the light reads the same on any seed
const RAMP = [[1, 0.2], [0.94, 0.42], [0.77, 0.6], [0.54, 0.64], [0.34, 0.56], [0.2, 0.46]] as const

const fromHsv = (hue: number, saturation: number, value: number): string => {
    const channel = (offset: number): string => {
        const k = (offset + hue * 6) % 6
        return Math.round(255 * value * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0')
    }
    return `#${channel(5)}${channel(3)}${channel(1)}`
}

export const seededGasColors = (seed: number): Colors => randomGasColors(createRng(deriveSeed(seed, 21)).next)

// The hue drifts a little from cloud top to night, and on some seeds the belts cross to another hue.
// The storm takes the hue opposite the clouds on the color wheel.
export const randomGasColors = (next: () => number): Colors => {
    const start = next()
    const walk = (next() < 0.5 ? -1 : 1) * (0.04 + 0.16 * next())
    const cross = next() < 0.3 ? (0.3 + 0.2 * next()) * (next() < 0.5 ? -1 : 1) : 0
    const richness = 0.65 + 0.5 * next()
    const storm = start + 0.42 + 0.16 * next()
    const hue = (at: number): number => ((at % 1) + 1) % 1
    const ramp = RAMP.map(([value, saturation], i) =>
        fromHsv(hue(start + walk * i / 5 + cross * Math.min(1, Math.max(0, (i - 1) / 2))), Math.min(1, saturation * richness), value))
    return [...ramp, fromHsv(hue(storm), 0.48, 1), fromHsv(hue(storm - walk * 0.3), 0.62, 0.8)] as unknown as Colors
}

export interface GasPreset {
    readonly seed: number
    readonly colors: GasPaletteId
    readonly gas: GasKnobs
    readonly scale: number
    readonly detail: number
    readonly cover: number
    // Degrees, as the Tilt and Tip sliders read
    readonly tilt: number
    readonly tip: number
    readonly ring: RingSpec | null
    // Null is the standing light alone.
    readonly lights: readonly (Partial<LightSource> & Pick<LightSource, 'position'>)[] | null
}

const preset = (
    seed: number, colors: GasPaletteId, { tip = 0, ...gas }: Partial<GasKnobs> & { tip?: number },
    { scale = 1, detail = 0, cover = 0.5, tilt = 0, ring = null, lights = null }: Partial<Omit<GasPreset, 'seed' | 'colors' | 'gas' | 'tip'>> = {},
): GasPreset => ({ seed, colors, gas: gasFrom(gas), scale, detail, cover, tilt, tip, ring, lights })

// Tilts run clockwise; every ring lies in its planet's equator.
const locked = (part: Partial<RingSpec>): RingSpec => ({ ...defaultRing(), ...part, equatorial: true, roll: 0, speed: MATCH_PLANET_SPEED })
const STANDING_RING = locked({ ...standingRing(), pitch: 10 })

export const GAS_PRESETS = {
    'Standing Giant': preset(31, 'sand', { bands: 10, banding: 0.6, curl: 0.55, streaks: 0.5, swirls: 0.6, contrast: 0.3, storm: 0.25, stormLat: -30, ovals: 0.2, tip: 10 },
        { cover: 0.62, tilt: 320, ring: STANDING_RING }),
    'Great Red': preset(12, 'rust', { bands: 11, banding: 0.55, curl: 0.65, streaks: 0.75, swirls: 0.7, swirlSize: 0.8, contrast: 0.3, storm: 0.45, ovals: 0.2 },
        { cover: 0.58, tilt: 4 }),
    'Hexagon': preset(8, 'sand', { bands: 15, banding: 0.85, curl: 0.12, streaks: 1, swirls: 0.2, contrast: 0.2, haze: 0.25, pole: 0.35, poleSides: 6, tip: 27 }, {
        cover: 0.6, tilt: 10,
        ring: locked({ style: 'bands', distance: 0.2, width: 0.95, density: 0.62, scale: 0.075, detail: 0.55, pitch: 27, seed: 7, colors: RING_PALETTES.sand }),
    }),
    'Candy Stripe': preset(5, 'rose', { bands: 22, banding: 1, curl: 0, streaks: 0.5, swirls: 0, contrast: 0.45, tip: 18 }, { cover: 0.55, tilt: 336 }),
    'Glass Marble': preset(31, 'cobalt', { bands: 4, banding: 0.15, curl: 1, streaks: 0.45, swirls: 1, swirlSize: 1.7, contrast: 0.45 },
        { scale: 1.2, detail: 1, cover: 0.55 }),
    'Quiet Ice': preset(9, 'glacier', { bands: 7, banding: 0.7, curl: 0.25, streaks: 1, swirls: 0.2, contrast: 0.1, haze: 0.62, storm: 0.12, stormLat: -28, pole: 0.2, tip: 8 }, {
        cover: 0.62, tilt: 278,
        ring: locked({ style: 'bands', distance: 0.45, width: 0.28, density: 0.45, scale: 0.05, pitch: 8, seed: 3, colors: RING_PALETTES.ice }),
    }),
    'Furnace': preset(77, 'ember', { bands: 8, banding: 0.2, curl: 0.9, streaks: 0.5, swirls: 0.85, contrast: 0.7 }, { scale: 0.8, detail: 1, cover: 0.36 }),
    'Storm Nursery': preset(18, 'absinthe', { bands: 9, banding: 0.5, curl: 0.8, streaks: 0.6, swirls: 0.9, swirlSize: 1.3, contrast: 0.3, storm: 0.8, stormLat: 14, ovals: 0.7 },
        { cover: 0.52 }),
    'Two Suns': preset(60, 'plum', { bands: 12, banding: 0.5, curl: 0.6, streaks: 0.85, swirls: 0.6, contrast: 0.3, storm: 0.3, stormLat: 24, tip: 14 }, {
        cover: 0.6, tilt: 346,
        lights: [{ position: [-0.55, -0.3], color: '#ffc08a' }, { position: [0.7, 0.35], color: '#7fb8ff', intensity: 0.8 }],
        ring: locked({ style: 'dust', distance: 0.16, width: 0.7, density: 0.5, scale: 0.12, detail: 0.6, pitch: 14, seed: 14, colors: RING_PALETTES.rose }),
    }),
} as const satisfies Record<string, GasPreset>
export type GasPresetName = keyof typeof GAS_PRESETS
export const GAS_PRESET_NAMES = Object.keys(GAS_PRESETS) as GasPresetName[]

/* The lights a preset sets, given where the type's standing light sits */
export const presetLights = (preset: GasPreset, standing: LightSource['position']): LightSource[] =>
    (preset.lights ?? [{ position: standing }]).map((light) => ({ ...defaultLight(light.position), ...light }))

// Knobs absent from a recipe. A new Gas Giant takes its seed's, from seededGiant.
export const DEFAULT_GAS = GAS_PRESETS['Standing Giant'].gas

// An equatorial ring's pitch is the tip, and near 0 it shrinks to a hairline.
const RING_CLEAR_TIP = 8
/* Degrees, at least RING_CLEAR_TIP either way */
export const ringClearTip = (tip: number): number => tip < 0 ? Math.min(tip, -RING_CLEAR_TIP) : Math.max(tip, RING_CLEAR_TIP)

/* What a seed's Gas Giant looks like. `cover` is the seed's Cover, which a null Cover knob follows. */
export interface SeededGiant {
    readonly gas: GasKnobs
    readonly scale: number
    readonly detail: number
    readonly cover: number
    // Degrees, as the Tilt and Tip sliders read
    readonly tilt: number
    readonly tip: number
    readonly ringed: boolean
}

const hundredths = (value: number): number => Math.round(value * 100) / 100 + 0

/* Starts at a named preset and strays a little from each of its values, so every seed looks picked on purpose. */
export const seededGiant = (seed: number): SeededGiant => {
    const rng = createRng(deriveSeed(seed, 61)).next
    const spread = (amount: number): number => (rng() * 2 - 1) * amount
    const chance = (share: number): boolean => rng() < share
    const name = GAS_PRESET_NAMES[Math.floor(rng() * GAS_PRESET_NAMES.length)]!
    const base: GasPreset = GAS_PRESETS[name]
    const { gas } = base
    const within = (key: GasKey, value: number, low: number = GAS_RANGES[key][0], high: number = GAS_RANGES[key][1]): number =>
        snapGas(key, Math.min(high, Math.max(low, value)))
    const storm = gas.storm > 0 || chance(0.4) ? within('storm', (gas.storm || 0.15 + 0.3 * rng()) + spread(0.1), 0.08, 0.85) : 0
    const pole = gas.pole > 0 || chance(0.15) ? within('pole', (gas.pole || 0.15 + 0.2 * rng()) + spread(0.06), 0.1, 0.45) : 0
    const rolled = {
        bands: within('bands', gas.bands + Math.round(spread(2.5)), 3),
        banding: within('banding', gas.banding + spread(0.15), 0.1),
        curl: within('curl', gas.curl + spread(0.15)),
        streaks: within('streaks', gas.streaks + spread(0.15), 0.2),
        swirls: within('swirls', gas.swirls + spread(0.15)),
        swirlSize: within('swirlSize', gas.swirlSize * (1 + spread(0.15)), 0.5, 1.8),
        contrast: within('contrast', gas.contrast + spread(0.1), 0.05, 0.75),
        haze: gas.haze > 0 ? within('haze', gas.haze + spread(0.12), 0.05) : chance(0.2) ? within('haze', 0.1 + 0.3 * rng()) : 0,
        storm,
        stormLat: within('stormLat', (chance(0.5) ? -1 : 1) * (10 + 25 * rng())),
        stormLon: within('stormLon', Math.round(spread(180))),
        ovals: within('ovals', gas.ovals + spread(0.15) + (storm > 0 ? 0.05 : 0)),
        pole,
        poleSides: pole > 0 ? gas.poleSides || (chance(0.3) ? 5 + Math.floor(3 * rng()) : 0) : 0,
        tip: Math.min(35, Math.max(-30, base.tip + Math.round(spread(10)))) + 0,
    }
    const scale = Math.min(KNOB_LIMITS.scale[1], Math.max(KNOB_LIMITS.scale[0], hundredths(base.scale * (1 + spread(0.15)))))
    const detail = chance(0.25) ? Math.min(KNOB_LIMITS.detail[1], Math.max(KNOB_LIMITS.detail[0], base.detail + (chance(0.5) ? 1 : -1))) : base.detail
    const cover = hundredths(Math.min(0.7, Math.max(0.35, base.cover + spread(0.06))))
    const tilt = (Math.round(spread(25)) + 360) % 360
    const ringed = chance(0.55)
    const { tip, ...shaped } = rolled
    return { gas: shaped, scale, detail, cover, tilt, tip: ringed ? ringClearTip(tip) : tip, ringed }
}

/* The editor section that holds each knob. The Gas Giant section's lock also holds the colors. */
export type GasSection = 'gas' | 'bands' | 'storms'
export const GAS_SECTIONS: Readonly<Record<GasKey, GasSection>> = {
    banding: 'bands', bands: 'bands', curl: 'bands', swirls: 'bands', swirlSize: 'bands', streaks: 'bands', contrast: 'bands', haze: 'bands',
    storm: 'storms', stormLat: 'storms', stormLon: 'storms', ovals: 'storms', pole: 'storms', poleSides: 'storms',
}

/* `next`, except for the knobs a locked section keeps from `kept` */
export const keepLocked = (next: GasKnobs, kept: GasKnobs | undefined, locked: (section: GasSection) => boolean): GasKnobs =>
    kept ? Object.fromEntries(GAS_KEYS.map((key) => [key, locked(GAS_SECTIONS[key]) ? kept[key] : next[key]])) as unknown as GasKnobs : next

export const seededGiantRing = (seed: number, palette: readonly string[]): RingSpec | null =>
    seededGiant(seed).ringed ? seededRing(seed, palette) : null
