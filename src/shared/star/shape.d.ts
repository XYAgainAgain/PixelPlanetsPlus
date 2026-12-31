import type { Node } from 'three/webgpu'

/* Edge distance over a round star's, 1 − `outline` to 1 + `outline` */
export declare const starBulge: (
    /* Unit, from the center to the squashed surface, in the star's frame (+y is down in PPP's picture) */
    toward: Node<'vec3'>,
    /* As in StarLook */
    seed: Node<'uint'>,
    /* Star radii, 0–0.3 */
    outline: Node<'float'>,
    /* As in StarLook */
    time: Node<'float'>,
) => Node<'float'>

export interface StarShape {
    seed: Node<'uint'>
    /* Equator radii, 0–0.3 */
    outline: Node<'float'>
    /* Pole-to-pole over equator width, above 0 */
    squash: Node<'float'>
    /* From starNumbers() */
    swell: Node<'float'>
    time: Node<'float'>
}
/* Where a unit sphere's vertex goes, in equator radii and the star's frame. `direction` is as in StarLook. Runs in a vertex shader. */
export declare const starPoint: (direction: Node<'vec3'>, shape: StarShape) => Node<'vec3'>

/* How far the ground bulges over how far the visible edge beside it does; 1 on a star with no outline.
   Without it, a crest keeps a bright edge and a trough darkens too early. Once per pixel is enough. */
export declare const starGain: (direction: Node<'vec3'>, eye: Node<'vec3'>, shape: Omit<StarShape, 'swell'>) => Node<'float'>

/* The `facing` of starHeat(), 0–1 */
export declare const starFacing: (
    /* As in StarLook */
    direction: Node<'vec3'>,
    /* The camera in the star's frame (+y is down), in equator radii, divided by `swell`. It must be outside the star. */
    eye: Node<'vec3'>,
    /* Above 0 */
    squash: Node<'float'>,
    /* From starGain() */
    gain?: Node<'float'> | null,
) => Node<'float'>
