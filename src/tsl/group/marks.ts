import { AlwaysDepth, Mesh, MeshBasicNodeMaterial, PlaneGeometry, WebGPUCoordinateSystem } from 'three/webgpu'
import { Discard, Fn, If, modelViewProjection, vec4 } from 'three/tsl'
import type { NF, NV4, UF } from '../common'

/* Depths of the flat layers, 0 near to 1 far. Prominences, field strokes, and Disks keep to 0.2–0.9. */
export const MARK = 0.95
// Parts a star's glow from the rest of it, for a stream's root
export const ROOT = 0.96
export const GLOW = 0.97
export const VEIL = 0.98
// Nearer than any star's pixels, so a second veil can cover a nova's shell alone
export const SHELL = 0.94
export const SHELL_VEIL = 0.945
const EMPTY = 0.9999

/* Art pixels: half the depth that all rings share, and how far a part's middle stands toward the viewer */
export interface Stand { readonly half: UF, readonly away: UF }
export const standAt = ({ half, away }: Stand, z: NF): NF => half.sub(away).sub(z).div(half.mul(2.0))

export const materialOf = (mesh: Mesh): MeshBasicNodeMaterial => mesh.material as MeshBasicNodeMaterial

/* In the vertex stage, because a depth from the fragment stage costs the GPU its early depth test */
export const atDepth = (material: MeshBasicNodeMaterial, depth: number): void => {
    const place = Fn((builder) => {
        const at = vec4(modelViewProjection as unknown as NV4).toVar()
        const near = builder.renderer.coordinateSystem === WebGPUCoordinateSystem ? depth : depth * 2 - 1
        return vec4(at.xy, (at.w as NF).mul(near), at.w)
    }) as unknown as () => NV4
    material.vertexNode = place()
}

/* Discards holes, so only what shows leaves a depth mark */
export const markPixels = (mesh: Mesh, depth: number): void => {
    const material = materialOf(mesh)
    const inner = material.fragmentNode as NV4
    material.fragmentNode = Fn(() => {
        const color = vec4(inner).toVar()
        If(color.w.lessThan(0.5), () => { Discard() })
        return color
    })()
    Object.assign(material, { depthTest: true, depthWrite: true, depthFunc: AlwaysDepth })
    atDepth(material, depth)
}

/* Squares that take every depth mark away, all of one material */
export const createWipes = (): (() => Mesh) => {
    const wipe = new MeshBasicNodeMaterial({ transparent: true, colorWrite: false, depthFunc: AlwaysDepth })
    atDepth(wipe, EMPTY)
    return () => Object.assign(new Mesh(new PlaneGeometry(1, 1), wipe), { frustumCulled: false })
}
