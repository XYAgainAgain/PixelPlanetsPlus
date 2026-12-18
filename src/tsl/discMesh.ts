import { CircleGeometry, Mesh, PlaneGeometry, type Material } from 'three/webgpu'

// Pixels; below this, trimming saves little
const TRIM_FROM = 256
// Quad units; a texel shows up to √2 art pixels from the corner it samples
const MARGIN = 0.006
const SEGMENTS = 32

/* radius: quad units from the center; the layer draws nothing past it */
export const createDiscMesh = (material: Material, radius = 0.5): Mesh => {
    const mesh = new Mesh(new PlaneGeometry(1, 1), material)
    mesh.userData['discRadius'] = radius
    return mesh
}

/* Trims the empty corners in geometry, since a shader branch rounds the noise differently on some GPUs.
   A build uploads the geometry it started with, so afterBuilds frees the outgoing one once builds settle. */
export const trimDisc = (mesh: Mesh, pixels: number, afterBuilds: (meshes: readonly Mesh[], free: () => void) => void): void => {
    const radius: unknown = mesh.userData['discRadius']
    if (typeof radius !== 'number') return
    // Odd counts put the star's texels on fragment edges, where a new triangle layout moves them
    const trim = pixels >= TRIM_FROM && pixels % 2 === 0
    if (trim === mesh.geometry instanceof CircleGeometry) return
    const outgoing = mesh.geometry
    mesh.geometry = trim
        ? new CircleGeometry((radius + MARGIN) / Math.cos(Math.PI / SEGMENTS), SEGMENTS)
        : new PlaneGeometry(1, 1)
    afterBuilds([mesh], () => { outgoing.dispose() })
}
