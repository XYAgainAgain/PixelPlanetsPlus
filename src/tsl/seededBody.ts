/* Free of three.js, so the link codec can share it. */
import { createRng, deriveSeed } from '../rng'
import { seededAtmosphere } from './atmosphereSpec'
import { seededAsh, type AshSettings } from './ashSpec'
import { ringClearTip, seededGiant } from './planets/gasGiantSpec'
import { seededPulsarLook } from './pulsar/spec'
import { DEFAULT_KNOBS, KNOB_LIMITS, hundredths, tipLimits } from './settings'
import { PLANETS, type PlanetTypeId, type PlanetValues } from './values'

/* What a seed rolls for every type; Pixels, the Look, the lights, and fixed palettes never roll. */
export interface SeededBody {
    // Degrees, as the pose sliders read
    readonly tilt: number
    readonly tip: number
    readonly pivot: number
    readonly scale: number
    readonly detail: number
    // The Rotation slider's value; negative is the standing direction
    readonly speed: number
    readonly atmosphere: boolean
    readonly ash: AshSettings
}

export const STANDING_SPEED = -0.1
const SPEEDS = [0.05, 0.1, 0.1, 0.15, 0.2] as const

const wrap = (degrees: number): number => ((degrees % 360) + 360) % 360

/* `ringed`: an equatorial ring rides the equator, and a tip near 0 shrinks it to a hairline. */
export const seededBody = (type: PlanetTypeId, seed: number, ringed = false): SeededBody => {
    const rng = createRng(deriveSeed(seed, 91)).next
    const spread = (amount: number): number => (rng() * 2 - 1) * amount
    let tilt = wrap(Math.round(spread(30)))
    let tip = Math.round(spread(30)) + 0
    const pivot = Math.floor(rng() * 360)
    const speed = (rng() < 0.2 ? 1 : -1) * SPEEDS[Math.floor(rng() * SPEEDS.length)]!
    // Mirrors abilitiesOf in share/planets.ts, which imports this file
    const { solid = false, layers }: PlanetValues = PLANETS[type]
    const scales = solid || layers.some(({ size }) => size !== undefined)
    const details = solid || layers.some(({ octaves }) => octaves !== undefined)
    const [low, high] = KNOB_LIMITS.scale
    let scale = scales ? Math.min(high, Math.max(low, hundredths(1 + spread(0.15)))) : DEFAULT_KNOBS.scale
    let detail = details && rng() < 0.25 ? (rng() < 0.5 ? 1 : -1) : DEFAULT_KNOBS.detail
    if (type === 'gasGiant1') {
        const giant = seededGiant(seed)
        ;({ tilt, tip, scale, detail } = giant)
    } else if (type === 'pulsar') {
        const { tip: viewed, roll } = seededPulsarLook(seed)
        tip = viewed
        tilt = roll
    }
    if (ringed) tip = ringClearTip(tip)
    const [lowest, highest] = tipLimits(type)
    // The Asteroid reads Tip as Pitch, 0–360.
    tip = type === 'asteroid' ? wrap(tip) : Math.min(highest, Math.max(lowest, tip))
    const atmosphere = seededAtmosphere(type, seed)
    return { tilt, tip, pivot, scale, detail, speed, atmosphere, ash: seededAsh(type, seed) }
}
