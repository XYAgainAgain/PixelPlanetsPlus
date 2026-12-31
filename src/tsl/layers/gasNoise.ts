import type { Node } from 'three/webgpu'
import { uvec4 } from 'three/tsl'

export { hashCell, solidNoise } from '../../shared/noise.js'

export type NU = Node<'uint'>

// The bitwise operators take vectors, but their types only allow a scalar
export const four = (value: Node<'uvec4'>): NU => value as unknown as NU
export const every = (value: number): NU => four(uvec4(value))
