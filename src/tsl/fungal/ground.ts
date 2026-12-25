import { MeshBasicNodeMaterial, Vector4 } from 'three/webgpu'
import { Fn, If, cos, dot, float, int, max, select, sin, sqrt, uniform, uniformArray, vec3, vec4 } from 'three/tsl'
import { fungalFlow, fungalGround, fungalLines } from '../../shared/fungal.js'
import { fungalSkin } from '../../shared/fungalSkins.js'
import { pixelize, planetUv, type NF, type NV3 } from '../common'
import { createLighting } from '../lighting'
import { createLightRig } from '../lightRig'
import { GROUND_COLORS, SLOTS } from '../planets/fungalPalette'
import type { GroundLook } from '../planets/fungalSpec'
import { myceliumLook, type LookInput } from './mycelium'

const switches = () => ({ ground: uniform(1), pools: uniform(1), mycelium: uniform(1) })

export const createFungalUniforms = () => ({
    pixels: uniform(100),
    // Radians
    rotation: uniform(0),
    tip: uniform(0),
    turn: uniform(0),
    seed: uniform(0, 'uint'),
    phase: uniform(0),
    // 0–1: 1–4 warp octaves, then 2–5 ground octaves
    warpQuality: uniform(1 / 3),
    groundQuality: uniform(1 / 3),
    warp: uniform(0.4),
    relief: uniform(0.7),
    veinScale: uniform(5),
    groundScale: uniform(1),
    veinSpread: uniform(0.5),
    thickness: uniform(1),
    pool: uniform(0.5),
    pulseRings: uniform(2),
    pulseLaps: uniform(13),
    rig: createLightRig(true),
    // Layers left on, then the ones this pass draws
    worn: switches(),
    shown: switches(),
    colors: uniformArray<'vec4'>(Array.from({ length: GROUND_COLORS }, () => new Vector4(1, 1, 1, 1)), 'vec4'),
})
export type FungalUniforms = ReturnType<typeof createFungalUniforms>

/* `feed` must run first */
export interface GroundHooks {
    readonly feed: (at: NV3) => NF
    readonly shade: (index: NF) => NF
}

export const createGroundMaterial = (u: FungalUniforms, hooks: GroundHooks, look: GroundLook): MeshBasicNodeMaterial => {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    material.fragmentNode = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const flat = uv.mul(2.0).sub(1.0).toVar()
        const out = vec4(0.0).toVar()
        If(dot(flat, flat).lessThan(0.99996), () => {
            const light = createLighting(uv, raw, u.pixels, u.rig, 'plain')
            const swing = (angle: typeof u.tip) => [cos(angle).toVar(), sin(angle).toVar()] as const
            const [[cosTilt, sinTilt], [cosTip, sinTip], [cosTurn, sinTurn]] = [swing(u.rotation), swing(u.tip), swing(u.turn)]
            const toPlanet = (view: NV3): NV3 => {
                const level = vec3(view.x.mul(cosTilt).sub(view.y.mul(sinTilt)), view.x.mul(sinTilt).add(view.y.mul(cosTilt)), view.z).toVar()
                const back = level.y.mul(sinTip).add(level.z.mul(cosTip)).toVar()
                return vec3(level.x.mul(cosTurn).sub(back.mul(sinTurn)), level.z.mul(sinTip).sub(level.y.mul(cosTip)), level.x.mul(sinTurn).add(back.mul(cosTurn))).toVar()
            }
            const at = toPlanet(vec3(flat, sqrt(float(1.0).sub(dot(flat, flat)))))
            const eye = vec3(cosTip.mul(sinTurn).negate(), sinTip, cosTip.mul(cosTurn)).toVar()
            const place = fungalFlow(at, u.seed, float(2.0).div(u.pixels), u.warpQuality)
            const scaled = { ...place, at: at.mul(u.groundScale).toVar(), footprint: place.footprint.mul(u.groundScale).toVar() }
            const ground = fungalGround(scaled, u, u.groundQuality)
            // The limb squeezes a pattern until its cells pass between samples
            const skin = fungalSkin(look, { ...scaled, footprint: scaled.footprint.div(max(dot(at, eye), 0.25)).toVar() }, { detail: u.groundQuality, time: u.phase })
            // Cover 0 has no veins to feed
            const feed = hooks.feed(at).mul(u.veinSpread.mul(8.0).clamp(0.0, 1.0)).toVar()
            const input: LookInput = { at, eye, toPlanet, ground, skin, lines: fungalLines(place, { ...u, feed }, u.phase, eye), light }
            const { index, glint } = myceliumLook(input, u)
            If(index.greaterThanEqual(0.0), () => {
                const shaded = hooks.shade(index).toVar()
                const color = select(glint.and(shaded.equal(index)), float(SLOTS.sheen), shaded)
                out.assign(vec4(light.shade(u.colors.element(int(color)).xyz), 1.0))
            })
        })
        return out
    })()
    return material
}
