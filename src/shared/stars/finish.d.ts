import type { MeshBasicNodeMaterial, UniformNode } from 'three/webgpu'
import type { ThreeModule } from './star.js'

/* Makes a finished material, whose fragmentNode gives linear light, write its host's colors at a light level of 0–1.
   Call it before the material's first use. Additive, Max, and premultiplied materials work, and an opaque one turns transparent. */
export declare const finish: (THREE: ThreeModule, material: MeshBasicNodeMaterial, light: UniformNode<'float', number>) => void
