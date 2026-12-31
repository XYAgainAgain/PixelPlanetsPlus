import type { Material, Mesh, Node, UniformNode } from 'three/webgpu'
import type { StrokeSink } from './field.js'

type Scalar = Node<'float'>
type V4 = Node<'vec4'>

export interface StrokeOptions {
    // Pieces: MOST_LINES, MOST_ARCS, or MOST_KINKED in field.js
    most: number
    // True when the pieces change every frame
    moving: boolean
    // The exposure's
    samples: Node<'int'>
    /* The magnetic axes `share` of the way from pose `pose` to the next one. A slow star has one pose, so a host can return its three axes. */
    axesAt: (pose: Node<'int'>, share: Scalar) => { x: Node<'vec3'>, y: Node<'vec3'>, z: Node<'vec3'> }
    // The field's outer radius, ring + tube
    field: Scalar
    // Points farther from the star than this are pulled in to it
    farthest?: number
}
/* What the host's material draws with. Each instance is one straight piece of a stroke, on a quad with corners from (0, 0) to (1, 1). */
export interface StrokeParts {
    /* The ends of the piece, for the vertex stage. xyz: in the star's frame. w: the place along the stroke, 0–1. */
    startOf: () => V4
    endOf: () => V4
    /* The same for the whole piece; w is its width. Hand it to `valueOf` as it is. */
    look: V4
    /* Which of the exposure's `copies` this mesh is. A smooth host divides its light by `copies`. */
    copy: UniformNode<'int', number>
    copies: UniformNode<'int', number>
    /* As in Strokes */
    run: UniformNode<'float', number>
    tail: UniformNode<'float', number>
    /* PPP's steps: 1 deep, 2 middle, 3 field, 4 spark, and 6 white. `place` is along the stroke, `toward` is the height above the star's center toward the eye, and `edge` darkens a wide stroke's sides, 0–0.6. */
    valueOf: (look: V4, place: Scalar, toward: Scalar, edge: Scalar) => Scalar
}
export interface Strokes extends StrokeSink {
    // One per copy; add them all to the scene
    meshes: Mesh[]
    /* Where the sparks are, 0–1, and how short: a spark lights 1 ÷ `tail` of its stroke */
    run: UniformNode<'float', number>
    tail: UniformNode<'float', number>
    /* Call it after buildField or buildArcs, with the exposure's samples */
    show: (samples: number, on?: boolean) => void
    dispose: () => void
}
/* Holds the pieces in instanced attributes, so it needs three.js's geometry and mesh classes. The material is the host's. */
export declare const createStrokes: (options: StrokeOptions, materialOf: (parts: StrokeParts) => Material) => Strokes
