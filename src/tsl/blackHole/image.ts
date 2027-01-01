import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three/webgpu'
import { abs, atan, clamp, cos, dot, float, floor, ivec2, length, max, min, mix, select, sin, smoothstep, sqrt, textureLoad, vec2, vec3 } from 'three/tsl'
import { imageTable, IMAGE_COLUMNS, IMAGE_ROWS, LAST_ROW, NEAREST } from './imageTable'
import type { NB, NF, NV3 } from '../common'
import type { RockImage } from '../ring/common'

// Late images shrink between these. GONE mirrors where the gas ends, in shared/blackHole/blackHole.js.
const [FADES, GONE] = [1.3 * Math.PI, 1.45 * Math.PI]

let table: DataTexture | null = null
const images = (): DataTexture => {
    if (table) return table
    table = new DataTexture(imageTable(), IMAGE_COLUMNS, IMAGE_ROWS, RGBAFormat, FloatType)
    table.minFilter = table.magFilter = NearestFilter
    table.needsUpdate = true
    return table
}

export const hasLateImage = (center: NV3): NB => center.z.lessThan(length(center).mul(Math.cos(2 * Math.PI - GONE)))

/* The `late` image comes around the other side, and the two meet, alike, as the rock passes right behind the hole */
export const imageOf = (scale: NF) => (center: NV3, late: boolean): RockImage => {
    const far = length(center).toVar()
    const aside = length(center.xy).toVar()
    const toRock = select(aside.greaterThan(1e-6), center.xy.div(max(aside, 1e-6)), vec2(1.0, 0.0))
    const out = (late ? toRock.negate() : toRock).toVar()
    const around = atan(aside, center.z)
    const angle = (late ? float(2 * Math.PI).sub(around) : around).toVar()
    const column = sqrt(float(NEAREST).div(max(far.mul(scale), NEAREST))).mul(IMAGE_COLUMNS - 1).toVar()
    const row = clamp(angle.div(LAST_ROW), 0.0, 1.0).mul(IMAGE_ROWS - 1).toVar()
    // By hand: a linear filter's steps are coarse enough to see a rock hop
    const [left, top] = [min(floor(column), IMAGE_COLUMNS - 2).toVar(), min(floor(row), IMAGE_ROWS - 2).toVar()]
    const read = (x: number, y: number) => textureLoad(images(), ivec2(vec2(left.add(x), top.add(y))))
    const across = column.sub(left)
    const { x: share, y: outward, z: onward } = mix(mix(read(0, 0), read(1, 0), across), mix(read(0, 1), read(1, 1), across), row.sub(top)).toVar()
    const grow = max(sqrt(outward.mul(outward).add(onward.mul(onward))), 1e-4).toVar()
    const [up, along] = [outward.div(grow), onward.div(grow)]
    const [away, turned] = [vec3(out.mul(sin(angle)), cos(angle)).toVar(), vec3(out.mul(cos(angle)), sin(angle).negate()).toVar()]
    const size = late ? smoothstep(FADES, GONE, angle).oneMinus() : float(1.0)
    return {
        spot: out.mul(share.mul(far)).toVar(), out,
        up: away.mul(up).add(turned.mul(along)).toVar(),
        way: turned.mul(up).sub(away.mul(along)).toVar(),
        grow: vec2(grow, share.add(0.001).div(abs(sin(angle)).add(0.001))).toVar(),
        size: size.toVar(),
        // A large rock reaches past both ends of the room that late images have
        depth: (offset, way, half) => late ? half.sub(1.0).add(clamp(angle.add(dot(offset, way).div(far)).div(Math.PI).sub(1.0), 0.001, 0.99)).negate() : center.z.add(offset.z),
    }
}
