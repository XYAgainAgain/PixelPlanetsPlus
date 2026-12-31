/* What the looks in streams/ and novas/ get and give back. Every `paint` returns a flat palette color with alpha 1, or alpha 0 for a hole. */
import type { NF, NV2, NV3, NV4, UF, UV3, UV4 } from '../common'

type Colors = readonly UV4[]

interface StreamPlace {
    // 0 at the donor's point, 1 where the gas lands
    readonly along: NF
    // From the point, in donor radii, so noise cells keep one size at any Distance; below 0 inside the donor
    readonly far: NF
    // −1 to 1 across the ribbon; above 0 on the side that leads in the orbit
    readonly across: NF
    // Which way the tube's skin faces here, on its near side and its far side. x: `across`, y: along the orbit's axis. Both hold still as the view turns.
    readonly front: NV2
    readonly back: NV2
    // 0 at the ribbon's edge, 1 where the skin faces the viewer
    readonly facing: NF
    // Half the ribbon's width here, in art pixels, 0.75 or more
    readonly wide: NF
    // The dither's order, 0–1
    readonly rank: NF
    // How far across the view the ribbon runs here: 1 side-on, toward 0 where it points at the viewer or away
    readonly lean: NF
}
export interface StreamUniforms {
    // 0–1 from the Stream slider, never 0 while it draws
    readonly flow: UF
    // 0–1, wrapped; move by whole cycles of it, or the loop won't close.
    // `flowNoise` repeats after LAP cells along x, so subtract phase × laps × LAP there.
    readonly phase: UF
    // Whole trips of the gas along the ribbon in one loop
    readonly laps: UF
    // Ribbon length, in donor radii
    readonly long: UF
    // Half the stream's width where it lands, in receiver radii
    readonly mouth: UF
    // Below 4096
    readonly salt: UF
    // Each star's 12 slots, in the order of SLOTS
    readonly donor: Colors
    readonly receiver: Colors
}
export interface StreamLook {
    /* Half the width at `along`, in donor radii, 0.02–0.4; runs on the CPU for every piece of the ribbon */
    readonly half: (along: number, flow: number) => number
    readonly paint: (place: StreamPlace, u: StreamUniforms) => NV4
    /* Heat added where the gas joins the disk (landing.ts). `gone`: 0 at the landing, 1 where the band ends. `off`: 0 along its middle, ±1 near its edges. */
    readonly landing: (gone: NF, off: NF, u: StreamUniforms) => NF
}

interface NovaPlace {
    // From the star's middle, in shares of `reach`, y down
    readonly at: NV2
    // Length of `at`, 0–1
    readonly far: NF
    readonly rank: NF
    // What the other stars do to a point of the gas, in the view's axes and shares of `reach`.
    // x: 1 in a star's lee, where no gas gets. y: 1 where the gas piles up against one.
    readonly meet: (point: NV3) => NV2
}
/* `deep`: how far the painted skin stands toward the viewer, in shares of `reach`; the other stars hide it by this, or by `shell` when there is none */
export interface NovaSkin { readonly color: NV4, readonly deep: NF }
export interface NovaUniforms {
    // 0–1 over NOVA_SECONDS; brighten over the first 0.15 or more
    readonly age: UF
    readonly phase: UF
    readonly salt: UF
    // The star's radius, in shares of `reach`
    readonly star: UF
    // Art pixels in one `reach`
    readonly pixels: UF
    // The shell's axes in the view's, unit vectors; the last is its pole. They turn with the orbit.
    readonly turn: readonly [UV3, UV3, UV3]
    // The orbit's tilt on screen, in turns
    readonly tilt: UF
    readonly colors: Colors
    // The star that feeds this one
    readonly donor: Colors
}
export const NOVA_SECONDS = 9
export interface NovaLook {
    /* The farthest the shell gets, in widths of the widest star, 0.5–1; the frame has room for 1 */
    readonly reach: number
    /* Heat added to the star at `age`, 0–1; no step over 0.1 in a sixtieth of a second */
    readonly flash: (age: number) => number
    /* The shell's radius, in shares of `reach` */
    readonly shell: (age: number, star: number) => number
    /* The host skips this half's pixels past this, in shares of `reach`; 0 draws nothing. `star` as in NovaUniforms. */
    readonly edge?: (age: number, star: number, front: boolean) => number
    /* Frees what `paint` made besides nodes, once its meshes are gone */
    readonly release?: (u: NovaUniforms) => void
    /* `front` is the half toward the viewer */
    readonly paint: (place: NovaPlace, u: NovaUniforms, front: boolean) => NV4 | NovaSkin
}
