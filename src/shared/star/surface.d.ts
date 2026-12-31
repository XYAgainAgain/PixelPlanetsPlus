import type { Node, UniformNode, Vector3 } from 'three/webgpu'
import type { HeatKnobs } from './heat.js'
import type { Loop, WornLooks } from './numbers.js'
import type { StarShape } from './shape.js'
import type { Spots } from './spots.js'
import type { CloudKnobs, CurlsKnobs, StarLook } from './types.js'

/* A star in star-looks.json, with `type` "star" */
export interface StarEntry {
    readonly look: WornLooks
    readonly settings: {
        /* The plain whole number, not spread */
        readonly seed: number
        /* Convection cells per star radius, above 0, before `scale` divides them */
        readonly cells: number
        /* Above 0 */
        readonly scale: number
        /* Octaves to add */
        readonly detail: number
        /* Least heat of the edge shade, 0–1 */
        readonly floor: number
        /* Spot size, 0–1.25 */
        readonly marks: number
        /* 0–1: spots, or clouds on the Cloud Deck */
        readonly cover: number
        readonly threads: number
        readonly contrast: number
        readonly patches: number
        readonly limb: number
        readonly warmth: number
        /* Equator radii, 0–0.3 */
        readonly outline: number
        /* Pole-to-pole over equator width, above 0 */
        readonly squash: number
        readonly poles: number
        /* 0–1 */
        readonly pulse: number
        /* Turns a second; negative runs back */
        readonly spin: number
        /* Churn cycles a second */
        readonly churn: number
    }
    /* #rrggbb, hottest first; the surface wears the first 7 */
    readonly colors: readonly string[]
    /* Radians: PPP's lean to the right, nod toward the viewer, and starting turn */
    readonly pose: { readonly tilt: number, readonly tip: number, readonly pivot: number }
    /* Rings and at most one disk, as PPP's RingSpec holds them: degrees, and lengths in PPP's planet widths. This kit doesn't draw them. */
    readonly rings?: readonly Readonly<Record<string, unknown>>[]
    /* PPP layers that are switched off: Surface, Corona, Prominences, and CoronaBack. The host leaves those meshes out. */
    readonly off?: readonly string[]
    /* Star widths, in art pixels, of the baked loops for the 2D map */
    readonly loop?: { readonly discs: readonly number[] }
}

export interface StarUniforms extends StarShape, HeatKnobs, CloudKnobs, CurlsKnobs {
    contrast: Node<'float'>
    samples: Node<'float'>
    blend: Node<'float'>
    /* The host sets this one: the camera in the star's frame, where +y is down, in equator radii. It must be outside the star. */
    eye: UniformNode<'vec3', Vector3>
    colors: readonly Node<'vec3'>[]
    spots: Spots
    /* The name of the look that the shader got as `first`. Set it when an entry may hold the same two looks the other way around. */
    first?: string | null
}
/* One set per star. Stars that wear the same looks can share a shader. */
export declare const createStarUniforms: () => StarUniforms

/* Phase is the host's clock ÷ `seconds` */
export declare const starLoop: (entry: Pick<StarEntry, 'settings'>) => Loop

/* Call it on every frame that moves. Never builds a shader. */
export declare const writeStar: (
    uniforms: StarUniforms,
    /* Its looks must be the ones that starSurface() got. Pass a new object after a change, because the kit keeps what it worked out. */
    entry: StarEntry,
    /* From samplesAcross(). MAP_SAMPLES when it bakes a map. */
    samples: number,
    /* At any size. The churn and the pulse follow it, and the turn follows the one in meshAngles(). */
    phase: number,
) => void

/* Radians, for a y-up mesh that PPP's camera would see from +z: `mesh.rotation.set(...meshAngles(entry, phase), 'ZXY')` */
export declare const meshAngles: (entry: StarEntry, phase: number) => [x: number, y: number, z: number]

type AnyLook = StarLook<CloudKnobs & CurlsKnobs>
/* The whole surface of a smooth star. Call it at the top of the host's fragment Fn, outside any If or Loop. */
export declare const starSurface: (
    /* As in StarLook */
    direction: Node<'vec3'>,
    uniforms: StarUniforms,
    first: AnyLook,
    second?: AnyLook | null,
    /* The most samples in a pixel, for thin detail: 1, or 4–10. 4 removes most of the grain at about 4 times the cost.
       Past 4, only pixels whose first 4 differ take the rest. A new number is a new shader, so a uniform with 1 or 4 switches between those two. With a uniform, a pixel whose first 2 agree stops there. */
    most?: number | Node<'int'>,
) => {
    heat: Node<'float'>
    facing: Node<'float'>
    /* As shown on screen (sRGB), for a host that writes its colors straight out */
    screen: Node<'vec3'>
    /* `screen` in linear light, for a `colorNode` */
    color: Node<'vec3'>
}

/* What far.d.ts reads back. Bake it on a flat picture whose `direction` is mapDirection(), after writeStar() with MAP_SAMPLES and phase 0.
   xyz: the screen color with no darker edge. w: its finished heat, which passes 0 and 1, so the map needs a float texture. */
export declare const starMap: (direction: Node<'vec3'>, uniforms: StarUniforms, first: AnyLook, second?: AnyLook | null, most?: number) => Node<'vec4'>
