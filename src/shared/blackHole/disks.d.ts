import type { Node } from 'three/webgpu'
import type { HoleUniforms } from './blackHole.js'
import type { Flow, Place } from './flow.js'
import type { LookId } from './kinds.js'

/* Added to the shade, and to the color toward hot; both are 0 for an even disk */
export interface Gas {
    readonly light: Node<'float'>
    readonly heat: Node<'float'>
    /* 0–1, holds gas at the outer rim, where the rest fades */
    readonly keep?: Node<'float'>
    /* In place of the kind's even disk */
    readonly base?: { readonly light: Node<'float'>, readonly heat: Node<'float'> }
}
export declare const TALL_LOOKS: ReadonlySet<string>
export declare const DISK_LOOKS: Readonly<Record<LookId, (flow: Flow) => (place: Place, u: HoleUniforms) => Gas>>
