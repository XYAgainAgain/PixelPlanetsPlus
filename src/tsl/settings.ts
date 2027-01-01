/* Free of three.js, so the link codec can share it */
import { DEFAULT_PULSAR, samePulsar, type PulsarKnobs } from './pulsar/spec'
import type { RingSpec } from './ring/spec'
import type { GasKnobs } from './planets/gasGiantSpec'
import type { PlanetTypeId } from './values'
import type { AshSettings } from './ashSpec'
import type { Flora } from './planets/fungalSpec'
import type { StarChoice } from './star/choice'
import type { DeadChoice } from './deadStar/choice'
import type { BuddyKnobs } from './star/buddy'
import type { System } from './group/system'
import type { HoleKnobs } from './blackHole/choice'

export const MAX_RINGS = 3

export interface PlanetKnobs {
    // Divides Godot's noise size, so 2 doubles features
    readonly scale: number
    // Octaves added to each fbm layer; at least one stays
    readonly detail: number
    // 0 clear to 1 overcast, inverting Godot's cloud_cover; null follows the seed
    readonly cover: number | null
    // Degrees, on top of the planet's tilt
    readonly ringRoll: number
    // Degrees: 0 edge-on, 90 face-on; negative puts the near half above center
    readonly ringPitch: number
    // Degrees the north pole leans toward the viewer; the Asteroid's Pitch
    readonly tip: number
    // Degrees about the spin axis, 360 being one loop of every layer; the Asteroid's Yaw
    readonly pivot: number
    // Absent means defaultAtmosphere(type)
    readonly atmosphere?: boolean
    readonly ash?: Partial<AshSettings>
    // Absent keys follow the seed
    readonly flora?: Partial<Flora>
    readonly pulsar?: PulsarKnobs
    readonly rings?: readonly RingSpec[]
    // Absent means DEFAULT_GAS
    readonly gas?: GasKnobs
    // Absent means the seed's star
    readonly star?: StarChoice
    readonly dead?: DeadChoice
    // Absent means the seed's hole
    readonly hole?: HoleKnobs
    readonly buddy?: BuddyKnobs
    // The first star has the planet's type; `star`, `dead`, and `buddy` don't count beside it
    readonly group?: System
}

export const STAR_TYPES = ['star', 'deadStar'] as const
export type StarTypeId = typeof STAR_TYPES[number]
export const isStarType = (type: PlanetTypeId): type is StarTypeId => (STAR_TYPES as readonly string[]).includes(type)

export const DEFAULT_KNOBS: PlanetKnobs = { scale: 1, detail: 0, cover: null, ringRoll: 0, ringPitch: 10, tip: 0, pivot: 0 }

// At Scale 3 the smallest layer size rounds up to one lattice cell; past 3.2 the tiling divides by 0
export const KNOB_LIMITS = {
    scale: [0.33, 3], detail: [-2, 3], cover: [0, 1], ringRoll: [0, 360], ringPitch: [-90, 90],
    tip: [-90, 360], pivot: [0, 360],
} as const

/* Degrees. Past 60° a flat type's limb crowds into noise. The Galaxy lies flat at −18° and leaves its frame past 35°, and the Legacy Black Hole's disk leaves it at any Tip. */
export const tipLimits = (type: PlanetTypeId): readonly [number, number] =>
    type === 'asteroid' ? [0, 360] : type === 'gasGiant1' || type === 'fungal' || type === 'pulsar' || type === 'blackHole' || isStarType(type) ? [-90, 90]
        : type === 'galaxy' ? [-18, 35] : type === 'legacyBlackHole' || type === 'legacyAsteroid' ? [0, 0] : [-60, 60]

// Lengths in planet widths; speed −1 runs backward at full speed
export const RING_LIMITS = {
    shape: [0, 1],
    distance: [0, 6], width: [0.01, 8], thickness: [0, 1], density: [0, 1], scale: [0.004, 1], detail: [0, 1],
    speed: [-1, 1], roll: [0, 360], pitch: [-90, 90], seed: [0, 999_999],
} as const

export const isDefaultKnobs = (knobs: PlanetKnobs): boolean =>
    (Object.keys(DEFAULT_KNOBS) as (keyof PlanetKnobs)[]).every((key) => knobs[key] === DEFAULT_KNOBS[key])
    && knobs.atmosphere === undefined && samePulsar(knobs.pulsar ?? DEFAULT_PULSAR, DEFAULT_PULSAR)
    && !knobs.rings?.length && knobs.gas === undefined && knobs.ash === undefined && knobs.flora === undefined && knobs.star === undefined && knobs.dead === undefined && knobs.hole === undefined && knobs.buddy === undefined && knobs.group === undefined

// Rounded where a knob enters, so links, exports, and the live view agree; + 0 drops negative zero
export const hundredths = (value: number): number => Math.round(value * 100) / 100 + 0
export const wholeDegrees = (value: number): number => Math.round(value) + 0

// Recipes hold whole degrees; shaders and dragPhase take radians
export const TILT_LIMITS = [0, 360] as const
export const radians = (degrees: number): number => degrees * Math.PI / 180

// Links pack the same ranges
export const SCENE_RANGES = {
    // The planet's center in canvas widths and heights, and every animation phase
    decimal: [-1000, 1000],
    lightPosition: [-1000, 1000], gradientPhase: [0, 1],
    density: [0, 2], brightness: [0, 2], starScale: [0.25, 4], specialStarMix: [0, 1],
} as const

export const DITHER_MODES = ['off', 'checker', 'bayer4', 'bayer8'] as const
export type DitherMode = typeof DITHER_MODES[number]
export const DEFAULT_DITHER: DitherMode = 'bayer4'

export interface LightSource {
    // Planet widths from the disc center, y down
    readonly position: readonly [number, number]
    readonly color: string
    readonly intensity: number
    // 0 hard edge to 100 widest dithered fade
    readonly focus: number
    // How fast the planet dims past LIGHT_REACH; 0 never dims
    readonly falloff: number
    readonly on: boolean
}

export interface PlanetLook {
    // Overlap: 0 lets the brightest light win, 1 adds them
    readonly drama: number
    readonly tintStrength: number
    // Overexposure: how far light past full strength washes toward white
    readonly highlight: number
}

export const MAX_LIGHTS = 3
export const DEFAULT_FOCUS = 20
export const DEFAULT_FALLOFF = 0.5
export const LIGHT_LIMITS = { intensity: [0, 3], focus: [0, 100], falloff: [0, 2] } as const
export const DEFAULT_LOOK: PlanetLook = { drama: 0.5, tintStrength: 0.89, highlight: 0.18 }
// Planet widths from the disc center. Past 1.1 Deep-Fold's bands go flat black; at 0.85 a lit crescent stays.
export const LIGHT_REACH = 0.85

export const defaultLight = (position: readonly [number, number]): LightSource =>
    ({ position, color: '#ffffff', intensity: 1, focus: DEFAULT_FOCUS, falloff: DEFAULT_FALLOFF, on: true })

export const isDefaultStyle = ({ color, intensity, focus, falloff, on }: LightSource): boolean =>
    color.toLowerCase() === '#ffffff' && intensity === 1 && focus === DEFAULT_FOCUS && falloff === DEFAULT_FALLOFF && on

export const isDefaultLook = (look: PlanetLook): boolean =>
    (Object.keys(DEFAULT_LOOK) as (keyof PlanetLook)[]).every((key) => look[key] === DEFAULT_LOOK[key])
