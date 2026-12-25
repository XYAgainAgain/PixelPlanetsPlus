import { DataTexture, LinearFilter, Vector3 } from 'three/webgpu'
import { If, abs, float, select, texture, uniform, vec2, vec4 } from 'three/tsl'
import type { NF, NV2, NV3, NV4 } from '../common'
import { SIZE_LIMITS } from '../planets/fungalSpec'
import type { Spot } from './fields'
import type { Sprout } from './plant'

const SIDE = 128
// Planet radii from a cap to its shadow
const CAST = 0.07

/* Octahedral map from a direction to 0–1; directionOf inverts it */
const unfold = (at: NV3): NV2 => {
    const flat = at.xy.div(abs(at.x).add(abs(at.y)).add(abs(at.z))).toVar()
    const signs = vec2(select(flat.x.lessThan(0.0), float(-1.0), float(1.0)), select(flat.y.lessThan(0.0), float(-1.0), float(1.0)))
    const folded = vec2(abs(flat.y).oneMinus(), abs(flat.x).oneMinus()).mul(signs)
    return select(at.z.lessThan(0.0), folded, flat).mul(0.5).add(0.5)
}
const directionOf = (texel: number): Spot => {
    const [x, y] = [(texel % SIDE + 0.5) / SIDE * 2 - 1, (Math.floor(texel / SIDE) + 0.5) / SIDE * 2 - 1]
    const z = 1 - Math.abs(x) - Math.abs(y)
    const [a, b] = z < 0 ? [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)] : [x, y]
    const long = Math.sqrt(a * a + b * b + z * z)
    return [a / long, b / long, z / long]
}

/* One map: vein feed in red, cap shadow in green */
export const createSoil = () => {
    const ink = new Uint8Array(SIDE * SIDE * 4)
    const map = new DataTexture(ink, SIDE, SIDE)
    map.magFilter = map.minFilter = LinearFilter
    const spots = Float64Array.from(Array.from({ length: SIDE * SIDE }, (_, i) => directionOf(i)).flat())
    // Toward the light, in the planet's frame
    const sun = uniform(new Vector3())
    const planted = uniform(0)
    // Per sprout: each texel's offset in `ink`, then its distance
    let near: (readonly [number, number])[][] = []
    let held: NV4 | null = null
    return {
        sun,
        /* Also reads for `shaded`, up-light where a shading cap stands */
        feed: (at: NV3): NF => {
            const read = vec4(0.0).toVar()
            If(planted.greaterThan(0.0), () => { read.assign(texture(map, unfold(at.add(sun.mul(CAST)).toVar())).level(float(0.0))) })
            held = read
            return read.x
        },
        shaded: () => held!.y.greaterThan(0.5),
        survey: (sprouts: readonly Sprout[]): void => {
            near = sprouts.map(({ at, size, shape }) => {
                const far = SIZE_LIMITS[1] * size * shape.wide * 3
                const mine: (readonly [number, number])[] = []
                for (let i = 0; i < SIDE * SIDE; i += 1) {
                    const apart = 2 - 2 * (at[0] * spots[i * 3]! + at[1] * spots[i * 3 + 1]! + at[2] * spots[i * 3 + 2]!)
                    if (apart < far * far) mine.push([i * 4, Math.sqrt(Math.max(0, apart))])
                }
                return mine
            })
        },
        grow: (sprouts: readonly Sprout[], sizes: readonly number[]): void => {
            planted.value = sizes.some((size) => size > 0) ? 1 : 0
            if (!planted.value) return
            ink.fill(0)
            sizes.forEach((size, i) => {
                const reach = size * sprouts[i]!.shape.wide
                if (reach > 0) for (const [texel, apart] of near[i]!) {
                    ink[texel] = Math.max(ink[texel]!, 255 * (1 - apart / (reach * 3)))
                    ink[texel + 1] = Math.max(ink[texel + 1]!, Math.min(255, 255 * (0.5 + (reach * 0.95 - apart) * 9)))
                }
            })
            map.needsUpdate = true
        },
        dispose: () => { map.dispose() },
    }
}
