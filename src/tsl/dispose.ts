import { Mesh, type Material, type Object3D } from 'three/webgpu'
import type { Free } from './star/kept'

/* Each part once, because meshes can share a geometry or a material */
export const disposeMeshes = (meshes: Iterable<Mesh>): void => {
    for (const part of new Set([...meshes].flatMap(({ geometry, material }) => [geometry, material as Material]))) part.dispose()
}
/* Off the stage at once, and gone when the running shader builds are done */
export const dropTree = (root: Object3D, free: Free, dispose: (meshes: readonly Mesh[]) => void = disposeMeshes): void => {
    root.removeFromParent()
    const meshes: Mesh[] = []
    root.traverse((object) => { if (object instanceof Mesh) meshes.push(object) })
    free(meshes, () => { dispose(meshes) })
}
