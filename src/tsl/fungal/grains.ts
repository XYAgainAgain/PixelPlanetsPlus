import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import { Fn, If, abs, attribute, cos, depth, dot, float, floor, int, length, max, mix, normalize, positionGeometry, select, sin, sqrt, step, uint, uniformArray, varying, vec2, vec3, vec4 } from 'three/tsl'
import { Color } from '../../palette'
import { pixelize, type NV2, type NV3, type NV4, type UF } from '../common'
import { solidNoise } from '../layers/gasNoise'
import { createLighting, ditherRank } from '../lighting'
import { toHex, toLch } from '../oklch'
import { SLOTS, toward } from '../planets/fungalPalette'
import type { FungalUniforms } from './ground'

const SPARK = 3
/* Sizes for a grain that is one speck, not a clump */
export const GRAIN = { spark: 0, speck: -1, nightSpark: -2 } as const

const flat = (node: NV4): NV4 => varying(node).setInterpolation('flat') as unknown as NV4
const read = (name: string): NV4 => attribute<'vec4'>(name, 'vec4')
export const lampOf = (place: NV2): NV3 => vec3(place.x.sub(0.5).mul(2.0), float(0.5).sub(place.y).mul(2.0), 0.8).normalize()

/* Lit, shaded, dark, spark, and dim spark */
export const createTones = (hexAt: (slot: number) => string) => {
    const tones = Array.from({ length: 5 }, () => new Vector4(1, 1, 1, 1))
    let swatches: readonly [string, string, string]
    const recolor = (): void => {
        const [, , hue] = toLch(hexAt(SLOTS.cap))
        const [light, chroma, glow] = toLch(hexAt(SLOTS.afterglow))
        swatches = [toHex([0.88, 0.075, hue]), toHex([0.6, 0.12, toward(hue, 290, 14)]), toHex([Math.min(0.95, light + 0.1), chroma, glow])]
        ;[swatches[0], swatches[1], toHex([0.31, 0.075, toward(hue, 290, 28)]), swatches[2], toHex([0.62, chroma * 0.85, glow])].forEach((hex, i) => {
            const { r, g, b } = Color.fromHex(hex)
            tones[i]!.set(r, g, b, 1)
        })
    }
    recolor()
    return { colors: uniformArray<'vec4'>(tones, 'vec4'), recolor, swatches: () => swatches }
}
export type Tones = ReturnType<typeof createTones>

export const createGrains = (u: FungalUniforms, range: UF, { colors }: Tones, most: number) => {
    const plane = new PlaneGeometry(2, 2)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    const [ball, lean] = ['ball', 'lean'].map((name) => {
        const buffer = new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage)
        geometry.setAttribute(name, buffer)
        return buffer
    }) as [InstancedBufferAttribute, InstancedBufferAttribute]
    geometry.instanceCount = 0

    // Tilt turns in the shader, because exports set it after `update`
    const tilted = (at: NV3): NV3 => vec3(at.x.mul(cos(u.rotation)).sub(at.y.mul(sin(u.rotation))), at.x.mul(sin(u.rotation)).add(at.y.mul(cos(u.rotation))), at.z)
    const center = Fn(() => tilted(read('ball').xyz))()
    const aBall = flat(vec4(center, read('ball').w))
    const aLean = flat(vec4(Fn(() => tilted(read('lean').xyz))(), read('lean').w))
    const corner = Fn(() => center.xy.add(positionGeometry.xy.mul(max(read('ball').w, u.pixels.div(300.0).add(0.4).floor().mul(2.0).div(u.pixels)).add(float(3.0).div(u.pixels)))))()
    const spot = varying(corner) as unknown as NV2

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = vec3(corner.mul(0.5), 0.0)
    material.fragmentNode = Fn(() => {
        const raw = vec2(spot.x, spot.y.negate()).mul(0.5).add(0.5).toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const at = vec2(uv.x.mul(2.0).sub(1.0), float(1.0).sub(uv.y.mul(2.0))).toVar()
        const [radius, strength] = [aBall.w, aLean.w]
        const off = at.sub(aBall.xy).toVar()
        const kept = float(0.0).toVar()
        const high = float(0.0).toVar()
        If(radius.lessThanEqual(0.0), () => {
            const home = floor(vec2(aBall.x, aBall.y.negate()).mul(0.5).add(0.5).mul(u.pixels))
            const steps = abs(floor(raw.mul(u.pixels)).sub(home)).toVar()
            kept.assign(step(steps.x.add(steps.y), floor(u.pixels.div(300.0).mul(strength).add(0.4))))
        })
        const share = off.div(max(radius, 0.001)).toVar()
        const away = dot(share, share).toVar()
        If(radius.greaterThan(0.0).and(away.lessThan(1.0)), () => {
            const rough = solidNoise(vec3(share.mul(1.9), aLean.x.add(aLean.y).mul(9.0)).add(16.0), uint(7)).sub(0.5)
            const rank = ditherRank(raw, u.pixels, u.rig.ditherMode)
            kept.assign(step(away.add(rough.mul(1.1)), strength.mul(1.5).sub(0.25).sub(rank.mul(mix(1.2, 0.6, strength)))))
            high.assign(sqrt(away.oneMinus()).mul(radius))
        })
        const z = aBall.z.add(high).toVar()
        const level = dot(at, at).oneMinus().toVar()
        const out = vec4(0.0).toVar()
        If(kept.greaterThan(0.0).and(level.lessThanEqual(0.00004).or(z.greaterThan(sqrt(max(level, 0.0))))), () => {
            const normal = normalize(vec3(off, high).div(max(radius, 0.001)).add(aLean.xyz.mul(0.8))).toVar()
            const light = createLighting(uv, raw, u.pixels, u.rig, 'plain', false, {
                away: (place) => length(uv.sub(place)).add(float(0.5).sub(dot(normal, lampOf(place))).mul(0.8)), seam: 0.1, softest: 0.24,
            })
            const shade = step(0.44, light.distance).add(step(0.76, light.distance)).toVar()
            const sparks = radius.equal(GRAIN.spark).or(radius.equal(GRAIN.nightSpark).and(shade.greaterThan(1.5)))
            const tone = select(sparks, step(strength, 0.5).add(SPARK), shade)
            out.assign(vec4(light.shade(colors.element(int(tone)).xyz), 1.0))
            depth.assign(range.sub(z.mul(0.5)).div(range.mul(2.0))).toStack()
        }).Else(() => {
            depth.assign(1.0).toStack()
        })
        return out
    })()

    const mesh = new Mesh(geometry, material)
    // The shader places every corner
    mesh.frustumCulled = false

    const [balls, leans] = [ball.array, lean.array]
    let live = 0
    let [cosTurn, sinTurn, cosTip, sinTip] = [1, 0, 1, 0]
    return {
        mesh,
        begin: (): void => {
            const [turn, tip] = [u.turn.value, u.tip.value]
            ;[live, cosTurn, sinTurn, cosTip, sinTip] = [0, Math.cos(turn), Math.sin(turn), Math.cos(tip), Math.sin(tip)]
        },
        /* In the planet's frame; plain numbers, because this runs for hundreds of grains a frame */
        add: (placeX: number, placeY: number, placeZ: number, awayX: number, awayY: number, awayZ: number, size: number, strength: number): void => {
            const [back, awayBack] = [placeZ * cosTurn - placeX * sinTurn, awayZ * cosTurn - awayX * sinTurn]
            const [viewX, viewY, viewZ] = [placeX * cosTurn + placeZ * sinTurn, placeY * cosTip - back * sinTip, placeY * sinTip + back * cosTip]
            // Wholly behind the disc
            if (live === most || viewZ < 0 && Math.sqrt(viewX * viewX + viewY * viewY) + Math.max(0, size) < 0.98 - 3 / u.pixels.value) return
            const n = 4 * live
            balls[n] = viewX
            balls[n + 1] = viewY
            balls[n + 2] = viewZ
            balls[n + 3] = size
            leans[n] = awayX * cosTurn + awayZ * sinTurn
            leans[n + 1] = awayY * cosTip - awayBack * sinTip
            leans[n + 2] = awayY * sinTip + awayBack * cosTip
            leans[n + 3] = strength
            live += 1
        },
        end: (): void => {
            geometry.instanceCount = live
            ball.needsUpdate = lean.needsUpdate = live > 0
        },
        dispose: (): void => {
            geometry.dispose()
            plane.dispose()
            material.dispose()
        },
    }
}
