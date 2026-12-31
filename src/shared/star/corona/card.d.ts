import type { Node, UniformNode, Vector3 } from 'three/webgpu'
import type { CoronaEntry } from './entry.js'
import type { CoronaKnobs, CoronaShape, CoronaStar } from './types.js'

/* Everything one star's corona cards read, for a camera with perspective */
export interface CoronaUniforms extends CoronaStar {
    knobs: CoronaKnobs
    swell: UniformNode<'float', number>
    colors: readonly UniformNode<'vec3', Vector3>[]
}
export declare const createCoronaUniforms: () => CoronaUniforms

/* Call it on every frame that moves, beside writeStar(). Never builds a shader. */
export declare const writeCorona: (
    uniforms: CoronaUniforms,
    /* Its style must be the corona that createCoronaCards() got */
    entry: CoronaEntry,
    /* As in writeStar() */
    samples: number,
    phase: number,
    /* The camera in the star's frame, in equator radii, like the `eye` of StarUniforms. It has to be outside the ball. */
    eye: { readonly x: number, readonly y: number, readonly z: number },
    /* The phase that meshAngles() got, if the star's rotation runs on another clock */
    turning?: number,
) => void

export interface CoronaCard {
    refresh: () => void
    /* In the star's frame and equator radii, so a y-up mesh negates y */
    position: Node<'vec3'>
    /* Light as the host blends it, and alpha, for `colorNode`; see ../../light.d.ts. The material is transparent and writes no depth, and it needs both sides. */
    color: Node<'vec4'>
}
/* Two cards for one star: first the one through its center, then the one that touches its near side. Test both against depth. */
export declare const createCoronaCards: (uniforms: CoronaUniforms, corona: CoronaShape) => CoronaCard[]
