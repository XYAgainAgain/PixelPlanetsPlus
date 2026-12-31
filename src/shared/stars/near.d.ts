import type { BufferGeometry, Mesh, MeshBasicNodeMaterial, Node } from 'three/webgpu'
import type { ThreeModule } from './star.js'

/* The cover of a ball at this share and light */
export declare const solidOf: (share: number, light: number) => number
/* 0–1, how much a star's front layers hide at this light */
export declare const hidingOf: (light: number) => number
/* A layer's color at this share and light. `hiding` is from hidingOf() for a layer in front of the ball. */
export declare const veiled: (color: Node<'vec4'>, share: Node<'float'>, light: Node<'float'>, hiding: Node<'float'>) => Node<'vec4'>
export declare const solidBall: (THREE: ThreeModule, geometry: BufferGeometry, position: Node<'vec3'>, color: Node<'vec3'>, solid: Node<'float'>) => Mesh<BufferGeometry, MeshBasicNodeMaterial>
/* A see-through layer, with its place in the star's frame. `order` is its place among the PLACES. */
export declare const card: (THREE: ThreeModule, geometry: BufferGeometry, position: Node<'vec3'>, color: Node<'vec4'>, order: number) => Mesh<BufferGeometry, MeshBasicNodeMaterial>
