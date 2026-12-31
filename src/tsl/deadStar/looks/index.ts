import type { Crust as SharedCrust, Crystal as SharedCrystal, Filled, Glow as SharedGlow, Moment, Neutron as SharedNeutron, Ripples as SharedRipples } from '../../../shared/deadStar/types.js'
import { bells } from '../../../shared/deadStar/bells.js'
import { caps } from '../../../shared/deadStar/caps.js'
import { cutGem } from '../../../shared/deadStar/cutGem.js'
import { halo } from '../../../shared/deadStar/halo.js'
import { kintsugi } from '../../../shared/deadStar/kintsugi.js'
import { lightning } from '../../../shared/deadStar/lightning.js'
import { liquid } from '../../../shared/deadStar/liquid.js'
import { magma } from '../../../shared/deadStar/magma.js'
import { plates } from '../../../shared/deadStar/plates.js'
import { pond } from '../../../shared/deadStar/pond.js'
import { silk } from '../../../shared/deadStar/silk.js'
import { sparkle } from '../../../shared/deadStar/sparkle.js'
import { timeOf } from '../../star/looks/parts'
import type { Rows, Table } from '../tables'
import type { DeadShared, LookKnobs } from '../uniforms'
import type { Crust, Crystal, Glow, Looks, Neutron } from './contract'
import type { LookId, LookPart } from './spec'

const momentOf = ({ salt, pixels, phase, churns, seconds, viewer }: DeadShared, k: Partial<LookKnobs>): Moment => ({
    seed: salt.value, cells: k.cells?.value ?? 0, octaves: k.octaves?.value ?? 0, open: k.open?.value ?? 0, samples: pixels.value,
    time: phase.value * churns.value, viewer: viewer.value.toArray(), phase: phase.value, churns: churns.value, seconds: seconds.value,
})
const rowsOf = ({ rows, fill }: Partial<Filled<object>>, u: DeadShared, k: Partial<LookKnobs>, table: Table): Rows | null =>
    (rows ? table(rows, (values) => { fill!(values, momentOf(u, k)) }) : null)

const plain = (look: SharedRipples | SharedNeutron): Neutron => (u, k, table) => {
    const rows = rowsOf(look, u, k, table)
    return (at) => look(at, u.salt, k, u.pixels, timeOf(u), rows)
}
const crystal = (look: SharedCrystal): Crystal => (u, k, table) => {
    const rows = rowsOf(look, u, k, table)
    return (at) => look(at, u.salt, k, u.pixels, timeOf(u), u.viewer, rows)
}
const crust = (look: SharedCrust): Crust => (u, k, table) => {
    const rows = rowsOf(look, u, k, table)
    return (at) => look(at, u.salt, k, u.pixels, timeOf(u), u, rows)
}
const glow = (look: SharedGlow): Glow => (u, k, table) => {
    const rows = rowsOf(look, u, {}, table)
    return (place) => look(place, u.salt, k.strength, u.pixels, timeOf(u), rows)
}

export const LOOK_FUNCTIONS: { readonly [Part in LookPart]: Readonly<Record<LookId<Part>, Looks[Part]>> } = {
    ripples: { bells: plain(bells), pond: plain(pond), silk: plain(silk) },
    crystal: { cutGem: crystal(cutGem), kintsugi: crystal(kintsugi) },
    neutron: { caps: plain(caps), liquid: plain(liquid) },
    crust: { lightning: crust(lightning), magma: crust(magma), plates: crust(plates) },
    glow: { halo: glow(halo), sparkle: glow(sparkle) },
}
