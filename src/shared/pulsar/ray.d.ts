import type { Node } from 'three/webgpu'
import type { Ray } from './beams.js'

type Scalar = Node<'float'>

/* A camera ray for beamLight, without its `behind`. t is 0 where the ray passes nearest to the star's center. */
export interface CameraRay extends Omit<Ray, 'behind' | 'at'> {
    eye: Scalar
    /* The t of the point it was made from */
    here: Scalar
}
/* `point` is on the drawn mesh and `eye` is the camera, both in the star's frame: use the mesh's inverse world matrix. Call it in the fragment stage. */
export declare const rayThrough: (point: Node<'vec3'>, eye: Node<'vec3'>) => CameraRay
