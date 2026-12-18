/* Free of three.js, so the link codec can share it */
import { DEFAULT_PULSAR, samePulsar, type PulsarKnobs } from './pulsar/spec'

export interface PlanetKnobs {
    // Divides Godot's noise size (a frequency), so 2 doubles features
    readonly scale: number
    // Octaves added to each fbm layer; at least one stays
    readonly detail: number
    // 0 clear to 1 overcast, inverting Godot's cloud_cover; null follows the seed
    readonly cover: number | null
    // Degrees, on top of the planet's tilt
    readonly ringRoll: number
    // Degrees: 0 edge-on, 90 face-on; negative puts the near half above center
    readonly ringPitch: number
    // Solid-body pose, degrees; rock/pose.ts has the order and directions
    readonly roll: number
    readonly pitch: number
    readonly yaw: number
    readonly pulsar?: PulsarKnobs
}

export const DEFAULT_KNOBS: PlanetKnobs = { scale: 1, detail: 0, cover: null, ringRoll: 0, ringPitch: 10, roll: 0, pitch: 0, yaw: 0 }

// At Scale 3 the smallest layer size rounds up to one lattice cell; past 3.2 the tiling divides by 0
export const KNOB_LIMITS = {
    scale: [0.33, 3], detail: [-2, 3], cover: [0, 1], ringRoll: [0, 360], ringPitch: [-90, 90],
    roll: [0, 360], pitch: [0, 360], yaw: [0, 360],
} as const

export const isDefaultKnobs = (knobs: PlanetKnobs): boolean =>
    (Object.keys(DEFAULT_KNOBS) as (keyof PlanetKnobs)[]).every((key) => knobs[key] === DEFAULT_KNOBS[key])
    && samePulsar(knobs.pulsar ?? DEFAULT_PULSAR, DEFAULT_PULSAR)

// Rounded where a knob enters, so links, exports, and the live view agree; + 0 drops negative zero
export const hundredths = (value: number): number => Math.round(value * 100) / 100 + 0
export const wholeDegrees = (value: number): number => Math.round(value) + 0

// Recipes hold whole degrees; shaders and dragPhase take radians
export const TILT_LIMITS = [0, 360] as const
export const radians = (degrees: number): number => degrees * Math.PI / 180

// Saved-scene ranges past the sliders; links pack the same ranges
export const SCENE_RANGES = {
    // The planet's center in canvas widths and heights, and every animation phase
    decimal: [-1000, 1000],
    lightPosition: [-1.6384, 1.6383], gradientPhase: [0, 1],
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
    readonly on: boolean
}

export interface PlanetLook {
    // Overlap: 0 lets the brightest light win, 1 adds the lights as real light does
    readonly drama: number
    readonly tintStrength: number
    // Overexposure: how far light past full strength washes toward white
    readonly highlight: number
}

export const MAX_LIGHTS = 3
export const DEFAULT_FOCUS = 20
export const LIGHT_LIMITS = { intensity: [0, 3], focus: [0, 100] } as const
export const DEFAULT_LOOK: PlanetLook = { drama: 0.5, tintStrength: 0.89, highlight: 0.18 }

export const defaultLight = (position: readonly [number, number]): LightSource =>
    ({ position, color: '#ffffff', intensity: 1, focus: DEFAULT_FOCUS, on: true })

export const isDefaultStyle = ({ color, intensity, focus, on }: LightSource): boolean =>
    color.toLowerCase() === '#ffffff' && intensity === 1 && focus === DEFAULT_FOCUS && on

export const isDefaultLook = (look: PlanetLook): boolean =>
    (Object.keys(DEFAULT_LOOK) as (keyof PlanetLook)[]).every((key) => look[key] === DEFAULT_LOOK[key])
