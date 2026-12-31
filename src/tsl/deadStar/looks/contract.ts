import type { NF, NV3 } from '../../common'
import type { CoronaKnobs, Place } from '../../star/corona/parts'
import type { CrystalInk, Ink } from '../../../shared/deadStar/types.js'
import type { Table } from '../tables'
import type { DeadShared, LookKnobs } from '../uniforms'

export type { CrystalInk, Ink }

/* A look's outer call runs outside Fn(), so toVar() and If() stay in the inner one.
   `at` is a unit direction in the star's frame, y through the poles, already bent by gravity. */
type Look<Out> = (u: DeadShared, k: LookKnobs, table: Table) => (at: NV3) => Out
export type Ripples = Look<Ink>
export type Crystal = Look<CrystalInk>
export type Neutron = Look<Ink>
/* Draws the quakes too */
export type Crust = Look<Ink>
/* 1 is white-hot, and 0 or less draws nothing. `place.t` runs 0–1 to the full reach. */
export type Glow = (u: DeadShared, k: CoronaKnobs, table: Table) => (place: Place) => NF

/* Budget at Size 1: a whole surface costs no more than the Star's Mommyship look */
export interface Looks {
    readonly ripples: Ripples
    readonly crystal: Crystal
    readonly neutron: Neutron
    readonly crust: Crust
    readonly glow: Glow
}
