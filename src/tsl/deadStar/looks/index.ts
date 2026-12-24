import { bells } from './bells'
import { caps } from './caps'
import type { Looks } from './contract'
import { cutGem } from './cutGem'
import { halo } from './halo'
import { kintsugi } from './kintsugi'
import { lightning } from './lightning'
import { liquid } from './liquid'
import { magma } from './magma'
import { plates } from './plates'
import { pond } from './pond'
import { silk } from './silk'
import { sparkle } from './sparkle'
import type { LookId, LookPart } from './spec'

export const LOOK_FUNCTIONS: { readonly [Part in LookPart]: Readonly<Record<LookId<Part>, Looks[Part]>> } = {
    ripples: { bells, pond, silk },
    crystal: { cutGem, kintsugi },
    neutron: { caps, liquid },
    crust: { lightning, magma, plates },
    glow: { halo, sparkle },
}
