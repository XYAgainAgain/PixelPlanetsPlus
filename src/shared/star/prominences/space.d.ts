import type { InstancedBufferGeometry, Node, UniformNode, Vector3 } from 'three/webgpu'
import type { CoronaEntry } from '../corona/entry.js'
import type { Fire, FireKnobs } from './fire.js'
import type { PieceClasses } from './pieces.js'

/* Everything one star's flames, arches, and eruptions read, for a camera with perspective. The classes come from the host's three.js. */
export interface FireUniforms {
    knobs: FireKnobs
    /* `launch` starts an eruption */
    fire: Fire
    colors: readonly UniformNode<'vec3', Vector3>[]
}
export declare const createFireUniforms: (three: PieceClasses) => FireUniforms

/* Call it on every frame that moves, beside writeStar(). Never builds a shader. */
export declare const writeFire: (
    uniforms: FireUniforms,
    entry: CoronaEntry,
    /* Pixels that a star radius spans one radius away from the camera: the picture's height in pixels × projectionMatrix.elements[5] ÷ 2 */
    focal: number,
    phase: number,
    /* The camera in the star's frame, in equator radii, like the `eye` of StarUniforms. It has to be outside the ball. */
    eye: { readonly x: number, readonly y: number, readonly z: number },
    /* 0–1 per launched eruption; see Fire.update() */
    clocks?: readonly number[],
    fades?: readonly number[],
) => void

export interface FireParts {
    /* Small arches and flames, then ropes, then bursts. Draw them in this order, and never cull them. */
    geometries: readonly [InstancedBufferGeometry, InstancedBufferGeometry, InstancedBufferGeometry]
    /* In the star's frame and equator radii, so a y-up mesh negates y */
    position: Node<'vec3'>
    /* Light × alpha as the host blends it, for `colorNode`; see ../../light.d.ts. Blend with One and OneMinusSrcAlpha, test depth, write none, and draw both sides. */
    color: Node<'vec4'>
}
/* One material on three meshes that share the star's transform, so there is only one shader to build */
export declare const createFireParts: (uniforms: FireUniforms) => FireParts
