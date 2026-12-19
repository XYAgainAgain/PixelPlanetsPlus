import { MeshBasicNodeMaterial, Vector4, type Mesh } from 'three/webgpu'
import {
    Fn, If, Loop, clamp, dot, float, floor, fract, min, mix, mod, sin, sqrt,
    uniform, vec2, vec4,
} from 'three/tsl'
import { circleCutout, pixelize, planetUv, rotateUv, spherify, tipSphere } from '../common'
import { createDiscMesh } from '../discMesh'
import { ditherRank } from '../lighting'
import type { DitherModeUniform } from '../lightRig'
import type { NF, NV2, UF, UV3 } from '../common'
import type { LayerValues } from '../values'

export interface StarSurfaceSharedUniforms {
    pixels: UF
    rotation: UF
    seed: UV3
    ditherMode: DitherModeUniform
}

export const createStarSurfaceUniforms = (v: LayerValues, shared: StarSurfaceSharedUniforms) => ({
    ...shared,
    time: uniform(0.0),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
})
export type StarSurfaceUniforms = ReturnType<typeof createStarSurfaceUniforms>

const makeCells = (tiles: number, direction: NV2) => Fn(([pIn, numCells]: [NV2, NF]) => {
    const p = pIn.mul(numCells)
    const d = float(1.0e10).toVar()
    // One flat loop: nested Loop() calls both name their counter `i`, so the inner shadows the outer
    Loop(9, ({ i }) => {
        const offset = vec2(float(i.div(3)).sub(1.0), float(i.mod(3)).sub(1.0))
        const tp = floor(p).add(offset).toVar()
        const wrapped = mod(tp, numCells.div(tiles)).toVar()
        const r = float(523.0).mul(sin(dot(wrapped, direction)))
        const hash = vec2(fract(r.mul(15.32354)), fract(r.mul(17.25865)))
        tp.assign(p.sub(tp).sub(hash))
        d.assign(min(d, dot(tp, tp)))
    })
    return sqrt(d)
})

export const createStarSurfaceLayer = (v: LayerValues, u: StarSurfaceUniforms): Mesh => {
    const cells = makeCells(v.tiles ?? 1.0, v.noise?.seeded ? u.seed.yz : vec2(53.3158, 43.6143))
    const timeSpeed = float(v.timeSpeed ?? 0.05)
    // Whole cells only: the grid wraps at the count, so a fraction would show a seam.
    const cellCount = (count: number): NF => v.nodes ? floor(float(count).div(v.nodes.scale).add(0.5)) : float(count)
    const nColors = v.nColors ?? 4
    const rotationOffset = v.rotationOffset ?? 0.0

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const alpha = circleCutout(uv).toVar()
        const rank = ditherRank(raw, u.pixels, u.ditherMode).toVar()

        if (v.tip) uv.assign(tipSphere(uv, u.rotation, v.tip, rotationOffset))
        else {
            uv.assign(rotateUv(uv, u.rotation.add(rotationOffset)))
            uv.assign(spherify(uv))
        }

        // Whole grid repeats, so the far limb's negative uv stays positive; the grid repeats every 1/tiles uv
        if (v.tip) uv.addAssign(8.0)
        const tiled = float(1.0 / (v.tiles ?? 1.0))
        // Floor-based, so the shifted grid stays positive for any time and either direction
        const drift = (rate: number): NF => {
            const scroll = u.time.mul(timeSpeed).mul(rate)
            return scroll.sub(floor(scroll.div(tiled)).mul(tiled))
        }
        const n = cells(uv.sub(vec2(v.tip ? drift(2.0) : u.time.mul(timeSpeed).mul(2.0), 0.0)), cellCount(10.0))
            .mul(cells(uv.sub(vec2(v.tip ? drift(1.0) : u.time.mul(timeSpeed), 0.0)), cellCount(20.0)))
            .mul(2.0).toVar()
        n.assign(clamp(n, 0.0, 1.0))
        n.mulAssign(mix(1.0, 1.3, rank))

        const steps = float(nColors - 1)
        const index = floor(n.mul(steps)).toVar()
        const col = vec4(u.colors[0]).toVar()
        If(index.greaterThanEqual(1.0), () => { col.assign(u.colors[1]) })
        If(index.greaterThanEqual(2.0), () => { col.assign(u.colors[2]) })
        If(index.greaterThanEqual(3.0), () => { col.assign(u.colors[3]) })

        return vec4(col.xyz, alpha.mul(col.w))
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
