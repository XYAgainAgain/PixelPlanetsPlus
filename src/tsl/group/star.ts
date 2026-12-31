import { AlwaysDepth, GreaterDepth, Group, Mesh, MeshBasicNodeMaterial, NormalBlending, type InstancedBufferGeometry, type Material } from 'three/webgpu'
import { Discard, Fn, If, float, floor, length, positionLocal, uniform, vec2, vec4 } from 'three/tsl'
import type { Shape } from '../../shared/star/roche.js'
import { writeTide } from '../../shared/star/tide.js'
import type { NV4, UF } from '../common'
import type { DeadStar } from '../deadStar/spec'
import type { StarTypeId } from '../settings'
import type { Picture } from '../star/core'
import { DEGREE } from '../star/pose'
import type { StarScene } from '../star/runtime'
import { artRank } from '../star/shape'
import type { Star } from '../star/spec'
import { GLOW, MARK, SHELL_VEIL, VEIL, atDepth, markPixels, materialOf } from './marks'
import type { Vector } from './orbits'

export const layer = (order: number): Group => Object.assign(new Group(), { renderOrder: order })
const meshesIn = ({ children }: Group): readonly Mesh[] => children as Mesh[]

/* View axes to the star's level ones; `tilt` is in degrees */
export const viewToLevel = (tilt: number, [x, y, z]: Vector): Vector => {
    const [c, s] = [Math.cos(-tilt * DEGREE), Math.sin(-tilt * DEGREE)]
    return [x * c - y * s, x * s + y * c, z]
}

/* A star's back glow, redrawn over what lies behind `depth`: the partners behind it and their glows, or a nova's shell */
const createVeil = (glow: Mesh, { u }: StarScene, reach: UF, depth: number): MeshBasicNodeMaterial => {
    const source = materialOf(glow)
    const amount = uniform(0).onObjectUpdate(({ object }) => object!.userData['swung'] as number)
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthFunc: GreaterDepth })
    material.positionNode = source.positionNode
    material.fragmentNode = Fn(() => {
        const raw = vec2(positionLocal.x.add(0.5), float(0.5).sub(positionLocal.y)).toVar()
        const out = length(floor(raw.mul(u.frame)).sub(u.frame.mul(0.5))).mul(2.0).div(u.pixels).sub(1.0).div(reach).clamp(0.0, 1.0)
        If(amount.mul(2.0).add(out).sub(1.0).lessThanEqual(artRank(u, raw).mul(0.98).add(0.01)), () => { Discard() })
        const color = vec4(source.fragmentNode as NV4).toVar()
        If(color.w.lessThan(0.5), () => { Discard() })
        return color
    })()
    atDepth(material, depth)
    return material
}
/* Redoes a glow's depth marks after a reset wipes them */
const createEcho = (glow: Mesh): MeshBasicNodeMaterial => {
    const source = materialOf(glow)
    const material = new MeshBasicNodeMaterial({ transparent: true, colorWrite: false, depthFunc: AlwaysDepth })
    material.positionNode = source.positionNode
    material.fragmentNode = source.fragmentNode
    atDepth(material, GLOW)
    return material
}

export type Ready = (mesh: Mesh) => boolean
interface Copies { readonly veils: readonly Mesh[], readonly echo: Mesh, over?: Mesh }
export interface Veiled { readonly amount: number, readonly order: number }

/* One star's layers, set to share a depth buffer with its partners. `free` waits for running shader builds. */
export const createStarView = (type: StarTypeId, scene: StarScene, partners: number, free: (meshes: readonly Mesh[], drop: () => void) => void) => {
    const { u } = scene
    const full = type === 'star'
    const [far, near] = scene.disk
    const [surface, second, third, behind] = scene.layers as readonly Group[]
    // A Dead Star's glow sits inside its layer, apart from the light it bends around the ball
    const glows = full ? behind! : second!.children[0] as Group
    const prominences = full ? third! : null
    // Mirrors the order inside each type's scene
    const ordered = full ? [[far, 1], [surface!, 3], [third!, 4], [second!, 6], [near, 8]] as const : [[far, 1], [surface!, 3], [near, 8], [third!, 9]] as const
    const [veils, echoes, overs] = [Array.from({ length: partners }, () => layer(0)), layer(0), layer(0)]
    const root = new Group().add(...scene.layers, ...scene.disk, ...veils, echoes, overs)
    const reach = uniform(1)

    const tuned = new WeakSet<Mesh>()
    const once = (group: Group, tune: (mesh: Mesh) => void): void => {
        for (const mesh of meshesIn(group)) if (!tuned.has(mesh)) { tuned.add(mesh); tune(mesh) }
    }
    const over = (mesh: Mesh): void => { materialOf(mesh).blending = NormalBlending }

    const copies = new Map<Mesh, Copies>()
    const copy = (glow: Mesh, material: Material, into: Group): Mesh => {
        const mesh = Object.assign(new Mesh(glow.geometry, material), { frustumCulled: false, visible: false, onBeforeRender: glow.onBeforeRender })
        mesh.userData['swung'] = 0
        into.add(mesh)
        return mesh
    }
    const copiesOf = (glow: Mesh): Copies => {
        const known = copies.get(glow)
        if (known) return known
        const veil = createVeil(glow, scene, reach, VEIL)
        const made = { veils: veils.map((group) => copy(glow, veil, group)), echo: copy(glow, createEcho(glow), echoes) }
        copies.set(glow, made)
        return made
    }
    const overOf = (glow: Mesh): Mesh => copiesOf(glow).over ??= copy(glow, createVeil(glow, scene, reach, SHELL_VEIL), overs)
    const all = ({ veils: worn, echo, over: shell }: Copies): readonly Mesh[] => [...worn, echo, ...(shell ? [shell] : [])]
    let glow: Mesh | undefined

    return {
        root, u,
        /* Can start a shader build */
        wear: (picture: Picture): void => {
            scene.wear(picture)
            once(far, over)
            once(glows, (mesh) => { over(mesh); markPixels(mesh, GLOW) })
            once(surface!, (mesh) => { markPixels(mesh, MARK) })
            if (full) once(second!, (mesh) => { markPixels(mesh, MARK) })
            glow = meshesIn(glows).find(({ visible }) => visible)
            for (const [old, made] of copies) {
                if (old !== glow) for (const mesh of all(made)) mesh.visible = false
                // The scene let this look go
                if (old.parent) continue
                copies.delete(old)
                for (const mesh of all(made)) mesh.removeFromParent()
                free(all(made), () => { for (const material of new Set(all(made).map(materialOf))) material.dispose() })
            }
        },
        /* `length` is from the center to the point in mean radii, and the ways are the view's */
        prepare: (picture: Picture, cells: number, { shape, length: long, toward }: { readonly shape: Shape | null, readonly length: number, readonly toward: Vector }, axis: Vector, ready: Ready): void => {
            scene.prepare(picture, cells, [0, 0])
            const { star } = picture
            reach.value = Math.max(0.05, full ? (star as Star).knobs.reach : (star as DeadStar).knobs.reach / (star as DeadStar).knobs.size)
            if (u.tide) {
                u.tide.bumps.value = u.outline.value + (long - 1) * (1 + u.outline.value)
                writeTide(u.tide, shape, viewToLevel(star.tilt, toward), viewToLevel(star.tilt, axis))
            }
            // three.js does all of a draw's work for 0 instances
            if (prominences) for (const mesh of meshesIn(prominences)) mesh.visible = (mesh.geometry as InstancedBufferGeometry).instanceCount > 0 && ready(mesh)
        },
        order: (base: number, glowAt: number): void => {
            for (const [group, order] of ordered) group.renderOrder = base + order
            glows.renderOrder = glowAt
        },
        /* By partner; null where nothing overlaps. `echoAt` is null when no partner's veil needs this glow's marks, and `shell` when no nova's shell is behind this star. */
        cover: (over: readonly (Veiled | null)[], echoAt: number | null, shell: Veiled | null, ready: Ready): void => {
            const made = glow && copies.get(glow)
            if (!glow || (!made && echoAt === null && !over.some(Boolean))) return
            if (shell || made?.over) {
                const mesh = overOf(glow)
                mesh.visible = shell !== null && ready(mesh)
                if (shell) { mesh.userData['swung'] = shell.amount; overs.renderOrder = shell.order }
            }
            const { veils: worn, echo } = made ?? copiesOf(glow)
            worn.forEach((mesh, i) => {
                const veiled = over[i] ?? null
                mesh.visible = veiled !== null && ready(mesh)
                if (!veiled) return
                mesh.userData['swung'] = veiled.amount
                veils[i]!.renderOrder = veiled.order
            })
            echo.visible = echoAt !== null && ready(echo)
            if (echoAt !== null) echoes.renderOrder = echoAt
        },
        /* What another part of the orbit can show, or a nova behind this star */
        hidden: (nova: boolean): Mesh[] => {
            const { veils: worn, echo } = glow ? copiesOf(glow) : { veils: [], echo: null }
            return [...worn.slice(0, 1), ...(echo ? [echo] : []), ...(prominences ? meshesIn(prominences) : []), ...(nova && glow ? [overOf(glow)] : [])].filter(({ visible }) => !visible)
        },
    }
}
export type StarView = ReturnType<typeof createStarView>
