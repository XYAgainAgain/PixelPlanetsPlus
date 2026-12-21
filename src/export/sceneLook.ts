import { DEFAULT_DITHER, defaultLight, isDefaultStyle, type DitherMode, type LightSource } from '../tsl/settings'
import type { SceneRecipeV3, Vec2 } from './types'

export const lightsOf = ({ body }: { body: Partial<SceneRecipeV3['body']> }): readonly LightSource[] | null =>
    body.lights ?? (body.light ? [defaultLight(body.light)] : null)

/* One default-style light is stored as its position alone, so each arrangement has one spelling. */
export const withLights = (body: SceneRecipeV3['body'], lights: readonly LightSource[] | null): SceneRecipeV3['body'] => {
    const { lights: _lights, ...rest } = body
    if (!lights) return { ...rest, light: null }
    const [only] = lights
    return lights.length === 1 && isDefaultStyle(only!)
        ? { ...rest, light: only!.position }
        : { ...rest, light: null, lights }
}

export const ditherModeOf = ({ dither, ditherMode }: Pick<SceneRecipeV3, 'dither' | 'ditherMode'>): DitherMode =>
    dither ? ditherMode ?? DEFAULT_DITHER : 'off'

export const withDither = (recipe: SceneRecipeV3, mode: DitherMode): SceneRecipeV3 => {
    const { ditherMode: _mode, ...rest } = recipe
    return { ...rest, dither: mode !== 'off', ...(mode !== 'off' && mode !== DEFAULT_DITHER && { ditherMode: mode }) }
}

const near = (left: Vec2, right: Vec2): boolean =>
    Math.abs(left[0] - right[0]) <= 5e-5 && Math.abs(left[1] - right[1]) <= 5e-5

/* Equal at the 4 decimals links carry. */
export const sameLights = (left: readonly LightSource[] | null, right: readonly LightSource[] | null): boolean =>
    left === right || (left !== null && right !== null && left.length === right.length && left.every((light, index) => {
        const other = right[index]!
        return near(light.position, other.position) && light.color === other.color && light.intensity === other.intensity
            && light.focus === other.focus && light.falloff === other.falloff && light.on === other.on
    }))
