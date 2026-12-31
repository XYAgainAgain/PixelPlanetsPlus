import * as shared from '../../../shared/deadStar/parts.js'
import type { NF } from '../../common'
import { timeOf } from '../../star/looks/parts'
import type { DeadShared } from '../uniforms'

export { askew, drift, salted, swing } from '../../star/noise'
export { slopedNoise } from '../../../shared/star/parts.js'
export { hotSpots, shockAt } from '../../../shared/deadStar/parts.js'

export const beat = (u: DeadShared, laps: number, start = 0): NF => shared.beat(timeOf(u), laps, start)
