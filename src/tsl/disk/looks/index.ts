import type { DiskLookId } from '../spec'
import type { DiskLook } from '../kit'
import { curls } from './curls'
import { cyclone } from './cyclone'
import { gas } from './gas'
import { grandArms } from './grandArms'
import { marble } from './marble'
import { rings } from './rings'
import { taffy } from './taffy'

export const DISK_FUNCTIONS: Readonly<Record<DiskLookId, DiskLook>> = { cyclone, taffy, rings, grandArms, curls, marble, gas }
