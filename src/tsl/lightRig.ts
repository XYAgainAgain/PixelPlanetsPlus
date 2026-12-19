import { Color, DataTexture, Vector2, Vector3, Vector4 } from 'three/webgpu'
import { texture, uniform } from 'three/tsl'
import {
    DEFAULT_DITHER, DEFAULT_FOCUS, DEFAULT_LOOK, DITHER_MODES, LIGHT_REACH, MAX_LIGHTS, type DitherMode, type LightSource, type PlanetLook,
} from './settings'

export {
    DEFAULT_DITHER, DEFAULT_LOOK, DITHER_MODES, MAX_LIGHTS, defaultLight, type DitherMode, type LightSource, type PlanetLook,
} from './settings'

// Halvings of brightness per quad unit of distance
export const FALLOFF = 5
const EXPOSURE_STOPS = 4
// Noise units (the asteroid dithers relief, not distance)
export const RELIEF_SEAM = 0.02
// Any wider and the asteroid's light and dark bands squeeze out the middle tone
const RELIEF_SOFTEST = 0.09
const ASTEROID_FORM = 1.15
// Quad units from the center where the asteroid's edge shading ends
const FORM_RADIUS = 0.2

// Shares of the default seam and the widest fade, blending linearly above the default focus
const focusShares = (focus: number): { hard: number, soft: number } => {
    if (focus <= DEFAULT_FOCUS) return { hard: focus / DEFAULT_FOCUS, soft: 0 }
    const soft = (focus - DEFAULT_FOCUS) / (100 - DEFAULT_FOCUS)
    return { hard: 1 - soft, soft }
}

export const createDitherMode = () => uniform(DITHER_MODES.indexOf(DEFAULT_DITHER))
export type DitherModeUniform = ReturnType<typeof createDitherMode>

const unshaded = new DataTexture(new Uint8Array(4), 1, 1)
unshaded.needsUpdate = true

/* One per planet instance, so an export never moves the live light; all uniforms, so no light edit recompiles */
export const createLightRig = (ringHost = false) => ({
    // One channel per light slot, read at the planet's art pixel; ringHost gives the slot for it
    ringShadow: ringHost ? texture(unshaded) : null,
    // Fragments across the planet in that texture, or 0 to skip the read
    ringShadowSide: uniform(0),
    // Fragment where the planet's quad starts in it
    ringShadowFrom: uniform(new Vector2()),
    // Effective lights first; power 0 marks an empty slot
    slots: Array.from({ length: MAX_LIGHTS }, () => ({
        // uv x, uv y, power, hard share
        place: uniform(new Vector4(0.5, 0.5, 0, 0)),
        // Linear RGB with its largest channel at 1, then the soft share
        color: uniform(new Vector4(1, 1, 1, 0)),
    })),
    // With one effective light: its display-encoded tint, then the distance its power takes off
    single: uniform(new Vector4(1, 1, 1, 0)),
    // Blended light uv, the asteroid's relief seam, the asteroid's edge shading
    relief: uniform(new Vector4(0.5, 0.5, RELIEF_SEAM, 0)),
    // 0 at the hardest focus, 1 from the default up; for layers dithering a ramp, not a distance
    seamShare: uniform(1),
    ditherMode: createDitherMode(),
    overlap: uniform(0),
    tintStrength: uniform(0),
    // Stops added to the exposure, then the brightening's and the white wash's strengths, 0–1
    exposure: uniform(new Vector3(0, 0, 0)),
})
export type LightRig = ReturnType<typeof createLightRig>

interface EffectiveLight {
    light: LightSource
    color: Color
    // Dimmed by the light's distance past the reach
    power: number
    // Where Deep-Fold's bands measure the light from
    at: readonly [number, number]
}

/* The handle itself inside LIGHT_REACH. Past it, the spot on the reach toward the handle, dimmed by (reach/distance) ^ falloff. */
export const standIn = ({ position, falloff }: LightSource): { at: readonly [number, number], dim: number } => {
    const away = Math.hypot(position[0], position[1])
    if (away <= LIGHT_REACH) return { at: position, dim: 1 }
    const share = LIGHT_REACH / away
    return { at: [position[0] * share, position[1] * share], dim: share ** falloff }
}

// Color brightness folds into power, so a black or zero-intensity light counts as off
export const effectiveLights = (lights: readonly LightSource[]): EffectiveLight[] => lights.flatMap((light) => {
    if (!light.on) return []
    const color = new Color(light.color)
    const peak = Math.max(color.r, color.g, color.b)
    const { at, dim } = standIn(light)
    // Filtered after dimming, since power 0 marks an empty slot in the shaders
    const power = light.intensity * peak * dim
    return power > 0 ? [{ light, color: color.multiplyScalar(1 / peak), power, at }] : []
})

const encodedTint = (channel: number, strength: number): number => (1 + (channel - 1) * strength) ** (1 / 2.2)

export const writeLightRig = (rig: LightRig, lights: readonly LightSource[], look: PlanetLook, dither: DitherMode): void => {
    const active = effectiveLights(lights)
    const shares = (light: LightSource) => focusShares(dither === 'off' ? DEFAULT_FOCUS : light.focus)
    rig.slots.forEach((slot, i) => {
        const entry = active[i]
        if (!entry) {
            slot.place.value.set(0.5, 0.5, 0, 0)
            slot.color.value.set(1, 1, 1, 0)
            return
        }
        const { light, color, power, at } = entry
        const { hard, soft } = shares(light)
        slot.place.value.set(at[0] + 0.5, at[1] + 0.5, power, hard)
        slot.color.value.set(color.r, color.g, color.b, soft)
    })

    if (active.length === 1) {
        const [{ color, power }] = active as [EffectiveLight]
        const tint = (channel: number): number => encodedTint(channel, look.tintStrength)
        rig.single.value.set(tint(color.r), tint(color.g), tint(color.b), -Math.log2(power) / FALLOFF)
    } else {
        rig.single.value.set(1, 1, 1, 0)
    }

    const weights = active.map(({ at, power }) => power * 2 ** (-FALLOFF * Math.hypot(...at)))
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    const blend = (fallback: number, value: (entry: EffectiveLight) => number): number => total > 0
        ? active.reduce((sum, entry, i) => sum + value(entry) * (weights[i]! / total), 0)
        : fallback
    const x = blend(0, ({ at }) => at[0])
    const y = blend(0, ({ at }) => at[1])
    const reliefSeam = blend(RELIEF_SEAM, ({ light }) => {
        const { hard, soft } = shares(light)
        return RELIEF_SEAM * hard + RELIEF_SOFTEST * soft
    })
    const t = Math.min(1, Math.hypot(x, y) / FORM_RADIUS)
    const form = total > 0 ? (1 - t * t * (3 - 2 * t)) * ASTEROID_FORM : 0
    rig.relief.value.set(x + 0.5, y + 0.5, reliefSeam, form)

    rig.seamShare.value = blend(1, ({ light }) => dither === 'off' ? 1 : Math.min(1, light.focus / DEFAULT_FOCUS))
    rig.ditherMode.value = DITHER_MODES.indexOf(dither)
    rig.overlap.value = look.drama
    rig.tintStrength.value = look.tintStrength
    // Below the default only the brightening fades; above it exposure climbs and the wash starts
    const past = Math.max(0, (look.highlight - DEFAULT_LOOK.highlight) / (1 - DEFAULT_LOOK.highlight))
    rig.exposure.value.set(EXPOSURE_STOPS * past, Math.min(1, look.highlight / DEFAULT_LOOK.highlight), past)
}
