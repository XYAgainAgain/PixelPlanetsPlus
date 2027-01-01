import { If, dot, float, floor, int, max, min, mix, pow, select, smoothstep, sqrt, vec2, vec3, vec4 } from 'three/tsl'
import { salted, swing } from './parts.js'
import { STEPS, outline } from './roche.js'

export const tideAt = ({ point, lobe }, way) => {
    const out = vec4(1.0).toVar()
    If(point.z.greaterThan(0.5), () => {
        const step = sqrt(max(float(1.0).sub(dot(way, point.xy)), 0.0).mul(0.5)).mul(STEPS).toVar()
        const first = min(floor(step), STEPS - 1).toVar()
        const pair = vec4(lobe.element(int(first))).toVar()
        const left = point.x.mul(way.y).sub(point.y.mul(way.x)).greaterThanEqual(0.0)
        const ends = select(left, pair.xy, pair.zw)
        out.assign(vec4(float(1.0).div(mix(ends.x, ends.y, step.sub(first))), step.div(STEPS), 0.0, 0.0))
    })
    return out.xy
}
export const tideEdge = (tide, way) => tideAt(tide, way).x

/* Mirrors tideEdge on the CPU */
export const edgeToward = ({ point, lobe }, x, y) => {
    const { x: px, y: py, z: stretched } = point.value
    const long = Math.hypot(x, y)
    if (stretched < 0.5 || long === 0) return 1
    const step = Math.sqrt(Math.max(0, 1 - (x * px + y * py) / long) / 2) * STEPS
    const first = Math.min(Math.floor(step), STEPS - 1)
    const { x: a, y: b, z: c, w: d } = lobe.array[first]
    const [near, far] = px * y - py * x >= 0 ? [a, b] : [c, d]
    return 1 / (near + (far - near) * (step - first))
}

export const edgeBound = ({ tide, outline }) => tide ? select(tide.point.z.greaterThan(0.5), tide.bumps, outline) : outline

export const thinned = ({ point }, steps) => {
    const near = smoothstep(0.12, 0.5, steps).oneMinus().mul(smoothstep(0.3, 0.8, point.w)).mul(point.z).toVar()
    return vec2(float(1.0).sub(near.mul(0.45)), near)
}

/* band.js gets these through its star, so that importing it doesn't load this file */
export const bandTide = (tide) => ({ point: tide.point, edge: (way) => tideEdge(tide, way), thin: (way) => thinned(tide, tideAt(tide, way).y) })

const luma = (color) => dot(color.xyz, vec3(0.3, 0.6, 0.1)).mul(color.w)
export const pointBand = ({ h, reach, near, at, seed }, out, paint) => {
    If(near.greaterThan(0.0).and(h.greaterThan(0.0)), () => {
        const far = swing(at.mul(6.0), salted(seed, 62)).mul(0.16).add(0.62)
        const band = paint(pow(h.div(reach).div(far), 0.62).oneMinus().max(0.0).mul(near.sqrt()).mul(0.95)).toVar()
        If(luma(band).greaterThan(luma(out)), () => { out.assign(band) })
    })
}

const edge = new Float64Array(2 * (STEPS + 1))
const written = new WeakMap()
export const writeTide = ({ point, lobe }, shape, toward, axis) => {
    if (!shape) { point.value.set(1, 0, 0, 0); return }
    const key = [...toward, ...axis, shape.plane[0], shape.plane[STEPS >> 1], shape.pole[STEPS >> 1]]
    if (point.value.z === 1 && written.get(lobe)?.every((value, i) => value === key[i])) return
    written.set(lobe, key)
    const aside = Math.hypot(toward[0], toward[1])
    const along = aside < 1e-6 ? [1, 0] : [toward[0] / aside, toward[1] / aside]
    outline(shape, toward, axis, along, edge)
    point.value.set(along[0], along[1], 1, aside)
    for (let i = 0; i < STEPS; i += 1) lobe.array[i].set(1 / edge[i], 1 / edge[i + 1], 1 / edge[STEPS + 1 + i], 1 / edge[STEPS + 2 + i])
}
