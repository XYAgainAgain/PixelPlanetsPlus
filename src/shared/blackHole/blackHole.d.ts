import type { Node, Texture, TextureNode, UniformArrayNode, UniformNode, Vector2, Vector3, Vector4 } from 'three/webgpu'
import type { LookId } from './kinds.js'

type U<T extends string, V> = UniformNode<T, V>

/* Lengths are horizon radii; x is right, y up, and z toward the viewer */
export interface HoleUniforms {
    seed: U<'uint', number>
    /* Horizon radii per art pixel */
    texel: U<'float', number>
    /* ahead, across, and pole are right-handed unit vectors */
    ahead: U<'vec3', Vector3>
    across: U<'vec3', Vector3>
    pole: U<'vec3', Vector3>
    /* 1 turns counterclockwise around the pole, −1 clockwise */
    spin: U<'float', number>
    phase: U<'float', number>
    /* Of the two layers of gas: their ages in cycles, then which cycle each is in */
    ages: U<'vec4', Vector4>
    weights: U<'vec2', Vector2>
    orbit: U<'float', number>
    shear: U<'float', number>
    twist: U<'float', number>
    /* Sine of the angle to the disk's plane, 0–1 */
    steep: U<'float', number>
    edgeOn: U<'float', number>
    rim: U<'float', number>
    tint: U<'float', number>
    inner: U<'float', number>
    /* ln(outer ÷ inner) */
    reach: U<'float', number>
    brightness: U<'float', number>
    contrast: U<'float', number>
    falloff: U<'float', number>
    beaming: U<'float', number>
    ring: U<'float', number>
    glow: U<'float', number>
    heat: U<'vec3', Vector3>
    ringColor: U<'vec3', Vector3>
    arms: U<'float', number>
    pitch: U<'float', number>
    armPhase: U<'float', number>
    /* Length, then HoleSpec's jetShape */
    jet: U<'vec4', Vector4>
    knots: U<'float', number>
    jetFlow: U<'float', number>
    jetLight: U<'float', number>
    /* Each: turn, ln(radius ÷ inner), width in e-folds, and strength */
    spots: readonly U<'vec4', Vector4>[]
    disk: UniformArrayNode<'vec3'>
    jetRamp: UniformArrayNode<'vec3'>
}
/* b: horizon radii from the middle. out: the way there. */
export interface SkyView {
    readonly cell: Node<'vec2'>
    readonly b: Node<'float'>
    readonly out: Node<'vec2'>
    readonly lens: TextureNode
    readonly u: HoleUniforms
}
export interface SkyPixel {
    readonly color: Node<'vec3'>
    readonly brightness: Node<'float'>
    /* 0–1, the dither threshold that lets it through dim gas */
    readonly rank: Node<'float'>
}
export interface HoleParts {
    readonly look?: LookId | null
    readonly bend?: boolean
    readonly jets?: boolean
    /* Absent leaves everything past the hole transparent */
    readonly behind?: ((view: SkyView) => SkyPixel) | null
    /* near: horizon radii toward the viewer, −10,000 where sky shows. beyond: half turns that the light made past the first. */
    readonly place?: ((near: Node<'float'>, beyond: Node<'float'>) => void) | null
    /* One pass; the four stack in this order to the whole picture */
    readonly only?: 'shadow' | 'disk' | 'ring' | 'jets' | null
}
export interface BlackHole {
    readonly uniforms: HoleUniforms
    /* cell: whole art pixels from the hole's middle, y up. rank: 0–1, the dither's threshold. Straight alpha. */
    readonly color: (cell: Node<'vec2'>, rank: Node<'float'>) => Node<'vec4'>
}
/* `table` holds lensTable() with a linear filter; it may be null with neither bend nor `behind` */
export declare const createBlackHole: (parts: HoleParts, table: Texture | null, three: { Vector2: typeof Vector2, Vector3: typeof Vector3, Vector4: typeof Vector4 }) => BlackHole
