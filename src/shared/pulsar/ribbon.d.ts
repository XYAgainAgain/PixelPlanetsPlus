import type { Node } from 'three/webgpu'
import type { StrokeParts } from './strokes.js'

type Scalar = Node<'float'>

export interface Ribbon {
    /* The material's vertexNode, with a true depth. The rest is for the fragment stage. */
    clip: Node<'vec4'>
    /* On the stroke's middle line, in the star's frame */
    point: Node<'vec3'>
    /* Along the stroke, 0–1 */
    place: Scalar
    /* 0–1 each: a core a few pixels wide at any zoom, and the glow around it. `thick` is 0–1, and thins both where a stroke fades. */
    profile: (thick: Scalar) => { core: Scalar, glow: Scalar }
}
/* A stroke's pieces as glowing lines that face a perspective camera, in any turned and evenly scaled group.
   Blend with MaxEquation: the pieces' round ends overlap, and added light would leave a bead at every joint. */
export declare const ribbon: (parts: Pick<StrokeParts, 'startOf' | 'endOf' | 'look'>) => Ribbon

/* A pulse on a field line, 0–1, with a soft head and a long tail. `look`, `run`, and `tail` come from StrokeParts. */
export declare const softSpark: (place: Scalar, look: Node<'vec4'>, run: Scalar, tail: Scalar) => Scalar
/* An arc's light along its length, 0–1: it tapers at both ends and varies between them, by the start that `kinked` gives each arc in `look` */
export declare const boltLight: (place: Scalar, look: Node<'vec4'>) => Scalar
