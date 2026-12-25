import { CircleGeometry, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, Vector3, type Texture } from 'three/webgpu'
import { Fn, If, abs, asin, atan, clamp, cos, depth, dot, float, int, length, max, normalize, positionGeometry, select, sign, sin, smoothstep, sqrt, step, texture, uint, uniform, varying, vec2, vec3, vec4 } from 'three/tsl'
import { pixelize, type NF, type NV2, type NV3, type NV4, type UF } from '../common'
import { createLighting, ditherRank } from '../lighting'
import { slopedNoise } from '../star/looks/parts'
import type { Spot } from './fields'
import { lampOf, type Tones } from './grains'
import type { FungalUniforms } from './ground'
import { EAST, FROM, WIND_AXIS, WIND_LAPS, plus, scaled } from './wind'

// The cover a cloud needs to hold together
const HOLD = 0.4
const SEGMENTS = 32

// `octaves` pairs puffs per planet radius with a share; `loose` is the dither at an edge, and `laid` how flat the wind presses the lumps
const BANKS = { octaves: [[3.1, 0.6], [7.3, 0.5], [16.7, 0.3]], loose: 0.22, crease: 0.3, relief: 0.9, laid: 1.35 } as const
const MURK = { octaves: [[2.5, 0.75], [6.3, 0.5], [15.1, 0.22]], loose: 0.5, crease: 0.24, relief: 0.6, laid: 2 } as const

const flat = (node: NV4): NV4 => varying(node).setInterpolation('flat') as unknown as NV4

/* `reach` is in planet radii. `map` holds the cover by longitude and latitude in the wind; without one, `cover` holds everywhere. */
export const createShell = (u: FungalUniforms, range: UF, { colors }: Tones, reach: number, salt: number, map?: Texture) => {
    const floor = uniform(0)
    const { octaves, loose, crease, relief, laid } = map ? BANKS : MURK
    const rows = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const
    const disc = new CircleGeometry(1, SEGMENTS)
    const geometry = new InstancedBufferGeometry()
    geometry.index = disc.index
    geometry.setAttribute('position', disc.getAttribute('position'))
    // Drawn 0 times, a mesh still builds its shader with the planet
    geometry.instanceCount = 0

    const tilted = (at: NV3): NV4 => vec4(at.x.mul(cos(u.rotation)).sub(at.y.mul(sin(u.rotation))), at.x.mul(sin(u.rotation)).add(at.y.mul(cos(u.rotation))), at.z, 0.0)
    const [east, axis, from] = rows.map((row) => flat(Fn(() => tilted(row))()).xyz) as [NV3, NV3, NV3]
    const corner = positionGeometry.xy.mul(float(1.01 * reach / Math.cos(Math.PI / SEGMENTS)).add(float(4.0).div(u.pixels)))
    const spot = varying(corner) as unknown as NV2

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = vec3(corner.mul(0.5), 0.0)
    material.fragmentNode = Fn(() => {
        const raw = vec2(spot.x, spot.y.negate()).mul(0.5).add(0.5).toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const at = vec2(uv.x.mul(2.0).sub(1.0), float(1.0).sub(uv.y.mul(2.0))).toVar()
        const away = dot(at, at).toVar()
        const out = vec4(0.0).toVar()
        const near = float(-9.0).toVar()
        const height = sqrt(max(float(reach * reach).sub(away), 0.0)).toVar()
        // Thins where the look only grazes the shell, so its edge frays
        const graze = smoothstep(0.0, 0.42, height).toVar()
        const inWind = (z: NF): NV3 => {
            const view = vec3(at, z).div(reach).toVar()
            return vec3(dot(view, east), dot(view, axis), dot(view, from)).toVar()
        }
        const coverAt = (place: NV3): NF => map
            ? texture(map, vec2(atan(place.x, place.z.add(0.00001)).div(2 * Math.PI).add(0.5), asin(clamp(place.y, -1.0, 1.0)).div(Math.PI).add(0.5))).level(float(0.0)).x
            : floor
        const place = inWind(height)
        const cover = coverAt(place).toVar()
        const z = height.toVar()
        if (map) If(away.greaterThan(1.0).and(cover.lessThan(HOLD * 0.6)), () => {
            const back = inWind(height.negate())
            const other = coverAt(back).toVar()
            If(other.greaterThan(cover), () => {
                place.assign(back)
                cover.assign(other)
                z.assign(height.negate())
            })
        })
        cover.mulAssign(graze)
        If(cover.greaterThan(HOLD * 0.5), () => {
            const lumps = float(0.0).toVar()
            const slope = vec3(0.0).toVar()
            octaves.forEach(([cells, weight], i) => {
                const seen = i ? clamp(u.pixels.div(2 * cells * laid).sub(1.5), 0.0, 1.0) : float(1.0)
                const read = slopedNoise(place.mul(vec3(cells, cells * laid, cells)).add(3.7 * i), uint(salt + i)).toVar()
                const share = seen.mul(weight).toVar()
                // Folded into round lumps with creases between, past the first octave
                lumps.addAssign((i ? abs(read.w).mul(2.4).sub(0.85) : read.w.mul(1.5)).mul(share))
                slope.addAssign(read.xyz.mul(i ? sign(read.w).mul(2.4) : float(1.5)).mul(share))
            })
            const held = cover.mul(lumps.add(1.0)).sub(HOLD).toVar()
            If(held.greaterThan(ditherRank(raw, u.pixels, u.rig.ditherMode).sub(0.5).mul(clamp(u.pixels.div(300.0), 0.4, 1.0)).mul(loose)), () => {
                const bumpy = place.sub(slope.mul(relief)).toVar()
                const normal = normalize(east.mul(bumpy.x).add(axis.mul(bumpy.y)).add(from.mul(bumpy.z))).toVar()
                const light = createLighting(uv, raw, u.pixels, u.rig, 'plain', false, {
                    away: (lamp) => length(uv.sub(lamp)).add(float(0.5).sub(dot(normal, lampOf(lamp))).mul(0.8)), seam: 0.1, softest: 0.24,
                })
                const dark = light.distance.sub(lumps.mul(crease)).toVar()
                const shade = step(0.44, dark).add(step(0.76, dark))
                out.assign(vec4(light.shade(colors.element(int(shade)).xyz), 1.0))
                near.assign(z)
            })
        })
        depth.assign(select(near.greaterThan(-8.0), range.sub(near.mul(0.5)).div(range.mul(2.0)), float(1.0))).toStack()
        return out
    })()

    const mesh = new Mesh(geometry, material)
    // The shader places every corner
    mesh.frustumCulled = false
    return {
        mesh,
        /* 0–1, for a shell without a map */
        cover: floor,
        update: (drawn: boolean): void => {
            geometry.instanceCount = drawn ? 1 : 0
            const [turn, tip, spin] = [u.turn.value, u.tip.value, u.phase.value * WIND_LAPS * 2 * Math.PI]
            const [cosTurn, sinTurn, cosTip, sinTip, c, s] = [Math.cos(turn), Math.sin(turn), Math.cos(tip), Math.sin(tip), Math.cos(spin), Math.sin(spin)]
            ;[plus(scaled(EAST, c), FROM, -s), WIND_AXIS, plus(scaled(FROM, c), EAST, s)].forEach(([x, y, z]: Spot, i) => {
                const back = z * cosTurn - x * sinTurn
                rows[i]!.value.set(x * cosTurn + z * sinTurn, y * cosTip - back * sinTip, y * sinTip + back * cosTip)
            })
        },
        dispose: (): void => {
            geometry.dispose()
            disc.dispose()
            material.dispose()
        },
    }
}
