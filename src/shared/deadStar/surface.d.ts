import type { Node, UniformNode, Vector3 } from 'three/webgpu'
import type { Loop } from '../star/numbers.js'
import type { DwarfKnobs } from './heat.js'
import type { QuakeUniforms } from './quakes.js'
import type { CrustKnobs, Crust, Crystal, CrystalKnobs, Glow, Neutron, Ripples, RowsNode } from './types.js'

/* A star in star-looks.json, with `type` "deadStar" */
export interface DeadEntry {
    /* Names of looks, spelled as their exports and their files. Null where nothing of it shows. */
    readonly look: {
        readonly kind: 'whiteDwarf' | 'neutronStar' | 'magnetar'
        /* A white dwarf's */
        readonly ripples?: string | null
        readonly crystal?: string | null
        /* A neutron star's */
        readonly neutron?: string
        /* A magnetar's */
        readonly crust?: string
    }
    readonly settings: {
        /* The plain whole number, not spread */
        readonly seed: number
        /* Ripples, facets, or cracks per star radius, before `scale` divides them */
        readonly cells: number
        readonly scale: number
        /* Octaves to add */
        readonly detail: number
        readonly contrast: number
        readonly warmth: number
        readonly limb: number
        /* As in seenPoint() */
        readonly bend: number
        /* Turns a second; negative runs back */
        readonly spin: number
        /* Churn cycles a second */
        readonly churn: number
        /* A white dwarf's, 0–1 */
        readonly ripples?: number
        readonly twoFaced?: number
        readonly grown?: number
        readonly scars?: number
        /* A neutron star's and a magnetar's, 0–1 */
        readonly hot?: number
        /* A magnetar's, 0–1 */
        readonly open?: number
        readonly quakes?: number
        /* A magnetar's magnetic field, which nothing here draws: how crowded and how tangled it is, 0–1, and its outer radius in star radii */
        readonly field?: number
        readonly tangle?: number
        readonly fieldRadius?: number
    }
    /* #rrggbb: six for the surface, hottest first, then scar, glow inner, glow middle, glow outer, crack, second face, field, and spark */
    readonly colors: readonly string[]
    /* The surface's six on the second face, or null for a star with one face */
    readonly secondColors?: readonly string[] | null
    /* Radians: PPP's lean to the right, nod toward the viewer, and starting turn */
    readonly pose: { readonly tilt: number, readonly tip: number, readonly pivot: number }
    /* Null without a glow */
    readonly corona: {
        /* A glow's export */
        readonly style: string
        /* Star radii above the edge */
        readonly reach: number
        /* 0–1 */
        readonly strength: number
    } | null
}

/* The looks one star wears. A white dwarf has ripples, a crystal, or both; a neutron star has `neutron`; and a magnetar has `crust`. */
export interface DeadLooks {
    readonly ripples?: Ripples | null
    readonly crystal?: Crystal | null
    readonly neutron?: Neutron | null
    readonly crust?: Crust | null
    readonly glow?: Glow | null
}
type Knob = UniformNode<'float', number>
export interface DeadUniforms extends DwarfKnobs, CrustKnobs, CrystalKnobs, QuakeUniforms {
    readonly looks: DeadLooks
    readonly rows: { readonly [Part in keyof DeadLooks]: RowsNode | null }
    seed: UniformNode<'uint', number>
    samples: Knob
    time: Knob
    /* The host sets this one before writeDead(): the camera in the star's frame, in star radii and outside the ball */
    eye: UniformNode<'vec3', Vector3>
    viewer: UniformNode<'vec3', Vector3>
    colors: readonly Node<'vec3'>[]
    second: readonly Node<'vec3'>[]
    strength: Knob
    gain: Knob
    reach: Knob
    across: Node<'vec3'>
    down: Node<'vec3'>
    far: Knob
}
/* One set per star */
export declare const createDeadUniforms: (looks: DeadLooks) => DeadUniforms

/* Phase is the host's clock ÷ `seconds` */
export declare const deadLoop: (entry: Pick<DeadEntry, 'settings'>) => Loop
/* Radians, for a y-up mesh that PPP's camera would see from +z: `mesh.rotation.set(...deadAngles(entry, phase), 'ZXY')` */
export declare const deadAngles: (entry: Pick<DeadEntry, 'settings' | 'pose'>, phase: number) => [x: number, y: number, z: number]

/* Call it on every frame that moves, after `eye`. Never builds a shader. */
export declare const writeDead: (
    uniforms: DeadUniforms,
    /* Its looks must be the ones that createDeadUniforms() got */
    entry: DeadEntry,
    /* The star's diameter on screen in pixels, one number for the whole star; see DeadLook */
    diameter: number,
    /* At any size */
    phase: number,
) => void

/* The whole surface of a smooth star. Call it inside the host's fragment Fn, on a round ball. On a neutron star or a magnetar it bends the light too. */
export declare const deadSurface: (
    /* As in DeadLook */
    direction: Node<'vec3'>,
    uniforms: DeadUniforms,
) => {
    heat: Node<'float'>
    facing: Node<'float'>
    /* As shown on screen (sRGB), for a host that writes its colors straight out */
    screen: Node<'vec3'>
    /* `screen` as the host blends it, for a `colorNode`; see ../light.d.ts */
    color: Node<'vec3'>
}
