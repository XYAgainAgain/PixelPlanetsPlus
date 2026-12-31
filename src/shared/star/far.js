import { acos, atan, clamp, cos, float, max, min, sin, vec2, vec3 } from 'three/tsl'
import { edgeShade } from './heat.js'
import { rampStep } from './ramp.js'

const COLORS = 7

export const MAP_WIDTH = 256
export const MAP_SAMPLES = MAP_WIDTH / Math.PI

export const mapDirection = (uv) => {
    const [around, down] = [uv.x.mul(2 * Math.PI).toVar(), uv.y.mul(Math.PI).toVar()]
    return vec3(sin(around).mul(sin(down)), cos(down), cos(around).mul(sin(down)))
}
export const mapPlace = (direction) => vec2(atan(direction.x, direction.z).div(2 * Math.PI), acos(clamp(direction.y, -1.0, 1.0)).div(Math.PI))
export const mapLevel = (samples) => float(MAP_SAMPLES).div(samples).max(1.0).log2()

const colorOf = (step, colorAt) => colorAt(clamp(step, 0.0, COLORS - 1).add(0.5).div(COLORS))
export const heatColor = (heat, colorAt) => colorOf(rampStep(heat, float(1.0)), colorAt)
export const farColor = (texel, facing, limb, limbFloor, colorAt) => {
    const at = (step) => colorOf(step, colorAt)
    const heat = texel.w.toVar()
    const edge = at(rampStep(edgeShade(heat, facing, { limb, limbFloor }), facing)).toVar()
    // A mean heat can land on a color that the ground doesn't have, so it only moves the mean color, and never past the edge's
    const moved = texel.xyz.add(edge).sub(at(rampStep(heat, float(1.0))))
    return clamp(moved, min(texel.xyz, edge), max(texel.xyz, edge))
}
