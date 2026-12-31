import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, Vector4, type UniformNode } from 'three/webgpu'
import { Discard, Fn, If, depth, dot, float, floor, length, max, positionGeometry, sqrt, uniform, varying, vec2, vec3, vec4 } from 'three/tsl'
import type { NV2, NV3, UF, UV4 } from '../common'
import { ditherRank } from '../lighting'
import { createDitherMode } from '../lightRig'
import type { NovaLook, NovaUniforms } from './contract'
import { meeting } from './impact'
import { standAt, type Stand } from './marks'

/* The meshes span −0.5 to 0.5; `frame` is that width in art pixels */
export const createNovaView = (look: NovaLook, colors: readonly UV4[], donor: readonly UV4[], partners: number) => {
    const axis = () => uniform(new Vector3())
    const u = { age: uniform(0), phase: uniform(0), salt: uniform(1), star: uniform(0.1), pixels: uniform(100), turn: [axis(), axis(), axis()] as const, tilt: uniform(0), colors, donor } satisfies NovaUniforms
    const frame = uniform(256)
    const ditherMode = createDitherMode()
    // The other stars, in shares of `reach` from this one. w: radius, 0 for none.
    const others = [uniform(new Vector4()), uniform(new Vector4())]
    // The same, but only those drawn before the shell; the rest cover it themselves
    const drawn = [uniform(new Vector4()), uniform(new Vector4())]
    const shell = uniform(1).onObjectUpdate(() => look.shell(u.age.value, u.star.value)) as UF
    const half = (front: boolean, tested: typeof others, over?: UniformNode<'vec3', Vector3>, stand?: Stand): Mesh => {
        const { edge } = look
        const limit = edge ? uniform(1).onObjectUpdate(() => Math.min(1, edge(u.age.value, u.star.value, front))) as UF : null
        // One art pixel over, for the ones the edge cuts through
        const room = limit ? u.pixels.mul(limit).add(1.0) : u.pixels
        const plane = vec2(positionGeometry.xy)
        const spot = varying(over ? over.xy.mul(vec2(1.0, -1.0)).add(plane.mul(over.z).mul(2.0)).mul(u.pixels).div(frame).clamp(-0.5, 0.5) : plane.mul(room.mul(2.0).div(frame).min(1.0))) as unknown as NV2
        const material = new MeshBasicNodeMaterial(stand ? { transparent: true, colorWrite: false } : { transparent: true, depthTest: false, depthWrite: false })
        material.positionNode = vec3(spot, 0.0) as NV3
        material.fragmentNode = Fn(() => {
            const raw = vec2(spot.x.add(0.5), float(0.5).sub(spot.y)).toVar()
            const rank = ditherRank(raw, frame, ditherMode).toVar()
            const at = floor(raw.mul(frame)).sub(frame.mul(0.5)).div(u.pixels).toVar()
            const far = length(at).toVar()
            const deep = sqrt(max(shell.mul(shell).sub(far.mul(far)), 0.0)).mul(front ? 1 : -1).toVar()
            const out = vec4(0.0).toVar()
            If(far.lessThan(limit ?? 1.0), () => {
                const skin = look.paint({ at, far, rank, meet: meeting(others) }, u, front)
                if ('deep' in skin) { out.assign(skin.color); deep.assign(skin.deep) } else out.assign(skin)
            })
            for (const { xy, z, w } of tested) {
                const off = at.sub(xy).toVar()
                const skin = z.add(sqrt(max(w.mul(w).sub(dot(off, off)), 0.0)))
                If(w.greaterThan(0.0).and(skin.greaterThan(deep)).and(length(off).lessThan(w)), () => { Discard() })
            }
            If(out.w.lessThan(0.5), () => { Discard() })
            if (stand) depth.assign(standAt(stand, deep.mul(u.pixels))).toStack()
            return out
        })()
        const mesh = new Mesh(new PlaneGeometry(1, 1), material)
        mesh.frustumCulled = false
        return mesh
    }
    // Once more over each other star, for the part of the shell that is nearer
    const late = [true, false].flatMap((front) => {
        const first = half(front, others, uniform(new Vector3()).onObjectUpdate(({ object }) => object!.userData['over'] as Vector3))
        return Array.from({ length: partners }, (_, n) => {
            const mesh = n ? Object.assign(new Mesh(first.geometry, first.material), { frustumCulled: false }) : first
            // The square around that star, in shares of `reach`: its middle and half its side
            const over = new Vector3()
            mesh.userData['over'] = over
            return { front, over, mesh }
        })
    })
    /* Both halves' depth, for rings */
    const stand = (at: Stand): readonly Mesh[] => [half(false, [], undefined, at), half(true, [], undefined, at)]
    return { u, stand, frame, ditherMode, others, drawn, behind: half(false, drawn), front: half(true, drawn), late }
}
