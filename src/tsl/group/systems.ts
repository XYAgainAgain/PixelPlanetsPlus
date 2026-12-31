import type { StarTypeId } from '../settings'
import { isSeeded, loadModel, type AnyChoice } from '../star/family'
import type { RingSpec } from '../ring/spec'
import { rollGroup } from './roll'
import type { Measured } from './measure'
import type { Worn } from './ringHosts'
import type { Opening } from './stories'
import type { System } from './system'

/* In the first download, unlike the stories and the math, which load with the first group */
let code: typeof import('./opening') | null = null
let loading: Promise<void> | null = null
export const loadSystems = (): Promise<void> | null => code ? null
    : loading ??= Promise.all([import('./opening'), loadModel('deadStar')]).then(([opening]) => { code = opening }).finally(() => { loading = null })
/* Throws until loadSystems resolves */
export const systemCode = (): NonNullable<typeof code> => {
    if (!code) throw new Error('loadSystems comes before a group of stars.')
    return code
}

/* Any choice of a class, look, or knob leaves a seed's star alone */
export const rollsGroup = (type: StarTypeId, seed: number, choice: AnyChoice): boolean => rollGroup(seed) !== null && isSeeded(type, choice)
export const openingFor = (type: StarTypeId, seed: number, choice: AnyChoice): Opening | null => rollsGroup(type, seed, choice) ? systemCode().seededOpening(type, seed) : null

type Rings = readonly RingSpec[]
export const groupFrame = (system: System, pixels: number): Measured => systemCode().measure(system, pixels)
export const groupRings = (system: System, rings: Rings, pixels: number): readonly Worn[] => systemCode().ringsOn(system, rings, pixels)
export const groupCells = (system: System, rings: Rings, pixels: number): number => systemCode().ringedCells(system, rings, pixels)
/* Names of a Scene Package's passes */
export const STAR_PASSES = ['Star A', 'Star B', 'Star C'] as const
export const GAS_PASS = 'Gas Stream'
