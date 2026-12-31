import { diskOf, seededDisk, withDiskKnobs, type Disk } from '../disk/spec'
import type { StarTypeId } from '../settings'
import type { AnyStar } from '../star/choice'
import { modelOf } from '../star/family'
import { remember } from './cast'
import { ease } from './orbits'

// An old one goes when a drag has made this many
const MOST = 40
const disks = new Map<string, Disk>()
/* The disk that a stream feeds, out to `rim` radii of the star that takes it. The same object for the same disk. */
export const fedDisk = (star: AnyStar, type: StarTypeId, rim: number, flow: number): Disk => {
    const { rims } = modelOf(type).body(star, 100)
    const [width, density] = [Math.max(0.05, rim - 1), ease(0, 0.12, flow) * (0.5 + 0.35 * flow)]
    const key = [star.seed, width, density, rims?.dust, rims?.gas].join(' ')
    return remember(disks, MOST, key, () => diskOf(withDiskKnobs(seededDisk(star.seed, { look: 'gas' }), { width, thickness: 0.24, density, detail: 0.7, arms: 2, planets: 0, gaps: 0, speed: 3 }), { rims }))
}
