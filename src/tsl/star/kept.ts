import type { Group, Mesh } from 'three/webgpu'
import { disposeMeshes } from '../dispose'

/* Calls `drop` once no shader build holds the meshes */
export type Free = (meshes: readonly Mesh[], drop: () => void) => void

// A star wears 8 at most; the rest wait for their look to come back
const MOST_MESHES = 16

interface Kept<T = unknown> { readonly part: T, readonly meshes: readonly Mesh[] }
/* `fixed` meshes count toward the cap but never leave. Without `free`, nothing leaves. */
export const createKept = (fixed: readonly Mesh[], free?: Free) => {
    // The longest unworn first
    const kept = new Map<string, Kept>()
    const all = (): Mesh[] => [...kept.values()].flatMap(({ meshes }) => meshes)
    return {
        keep: <T>(key: string, make: () => readonly [part: T, ...places: (readonly [Mesh, Group])[]]): Kept<T> => {
            let known = kept.get(key) as Kept<T> | undefined
            if (!known) {
                const [part, ...places] = make()
                for (const [mesh, group] of places) { mesh.visible = false; group.add(mesh) }
                known = { part, meshes: places.map(([mesh]) => mesh) }
            }
            kept.delete(key)
            kept.set(key, known)
            return known
        },
        /* Ask for every `worn` mesh through `keep` first */
        wear: (worn: readonly Mesh[], shows: (mesh: Mesh) => boolean): void => {
            for (const mesh of all()) mesh.visible = worn.includes(mesh) && shows(mesh)
            if (!free) return
            let count = fixed.length + all().length
            for (const [key, { meshes }] of kept) {
                if (count <= MOST_MESHES || worn.includes(meshes[0]!)) return
                count -= meshes.length
                kept.delete(key)
                for (const mesh of meshes) mesh.removeFromParent()
                free(meshes, () => { disposeMeshes(meshes) })
            }
        },
        dispose: (): void => { disposeMeshes([...fixed, ...all()]) },
    }
}
