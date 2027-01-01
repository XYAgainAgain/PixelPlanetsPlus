import type { Node } from 'three/webgpu'
import type { HoleUniforms } from './blackHole.js'

/* x: one jet's light here, below −1 off it. y: how far along its middle line. Gas farther from the viewer than `depth` is hidden. */
export declare const jetLight: (at: Node<'vec2'>, axis: Node<'vec3'>, above: boolean, depth: Node<'float'>, u: HoleUniforms) => Node<'vec2'>
