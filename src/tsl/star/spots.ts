import { Vector4 } from 'three/webgpu'
import { uniform, uniformArray } from 'three/tsl'
import { SPOT_GROUPS, SPOT_MARKS, readSpots as readShared } from '../../shared/star/spots.js'
import type { NV3 } from '../common'
import { timeOf } from './looks/parts'
import type { StarShared } from './uniforms'

export { placeSpots as reseedSpots } from '../../shared/star/spots.js'

const vectors = (count: number) => uniformArray<'vec4'>(Array.from({ length: count }, () => new Vector4(0, 0, 1, 1)), 'vec4')

export const createSpots = () => ({
    cover: uniform(0),
    places: vectors(SPOT_GROUPS),
    sizes: vectors(SPOT_GROUPS),
    marks: vectors(SPOT_GROUPS * SPOT_MARKS),
})
export type Spots = ReturnType<typeof createSpots>

export const readSpots = (from: NV3, u: StarShared, spots: Spots) => readShared(from, u.salt, spots, u.pixels, timeOf(u))
