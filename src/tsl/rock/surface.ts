import {
    BufferAttribute, BufferGeometry, Data3DTexture, LinearFilter, Matrix3, Mesh, MeshBasicNodeMaterial, RedFormat, Sphere,
    SphereGeometry, Vector3, Vector4, type Node,
} from 'three/webgpu'
import {
    Fn, If, attribute, cameraProjectionMatrix, dot, float, floor, int, max, min, mix, modelViewMatrix, normalize,
    positionGeometry, texture3D, uint, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import type { NF, NV2, NV3 } from '../common'
import { createLighting } from '../lighting'
import { createLightRig, effectiveLights, type LightSource } from '../lightRig'
import type { LayerValues } from '../values'
import type { BuiltRock } from './mesh'
import { SHADOW_BAND } from './shadowBand'

export const createRockUniforms = (v: LayerValues) => ({
    pixels: uniform(100.0),
    rig: createLightRig(),
    crowding: uniform(0.0),
    colors: v.colors.map((c) => uniform(new Vector4(...c))),
    // Rock space to view space, and its transpose back
    turn: uniform(new Matrix3()),
    unturn: uniform(new Matrix3()),
    fit: uniform(1.0),
    hashSeed: uniform(0, 'uint'),
    grain: uniform(0.0),
    // Volume points sit at texel centers, so the texture spans a little more than the cube
    toVolume: uniform(1.0),
})
export type RockUniforms = ReturnType<typeof createRockUniforms>

// [one light, several even lights]: several hang lower and reach less, or three would leave no dark side
// Height is in planet widths in front of the picture plane; borders are shares of the turn away from the light
const LIGHT_HEIGHT = [0.68, 0.45] as const
const FIRST_BORDER = [0.15, 0.13] as const
const SECOND_BORDER = [0.38, 0.33] as const

/* 0 for one light, 1 from two equal ones, so a faint light changes little */
export const writeCrowding = (u: RockUniforms, lights: readonly LightSource[]): void => {
    const powers = effectiveLights(lights).map(({ power }) => power)
    const most = Math.max(...powers)
    u.crowding.value = powers.length ? Math.min(1, powers.reduce((sum, power) => sum + power, 0) / most - 1) : 0
}

// Light-distance units from facing a light to facing away; steep, so a light adds little past its dark edge
const TURN_SPAN = 2.9
const HOLLOW = 1.0 * TURN_SPAN
const RIDGE = 0.25 * TURN_SPAN
const SEAM = 0.24 * TURN_SPAN
const SOFTEST = 0.6 * TURN_SPAN
const SHADOW_DEPTH = 0.45 * TURN_SPAN

// Clip depth per quad unit; WebGPU's plane sits 0.1 from the near end, so nothing may reach 2.4 quads forward
const DEPTH_SLIVER = 0.04

/* Keeps a sliver of depth so the perspective camera draws on the flat layers' art grid */
const flattenToPlane = (position: NV3): Node<'vec4'> => {
    const flat = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(position.xy, 0.0, 1.0)).toVar()
    return vec4(flat.xy, flat.z.sub(position.z.mul(flat.w).mul(DEPTH_SLIVER)), flat.w)
}

const integerHash = Fn(([x, y, z, seed]: [NF, NF, NF, Node<'uint'>]) => {
    const h = uint(int(x)).mul(uint(0x9E3779B1)).bitXor(uint(int(y)).mul(uint(0x85EBCA77)))
        .bitXor(uint(int(z)).mul(uint(0xC2B2AE3D))).bitXor(seed).toVar()
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2C1B3C6D)))
    h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297A2D39)))
    return float(h.bitXor(h.shiftRight(uint(15))).shiftRight(uint(8))).div(16777216)
})

/* Tilts the normal for detail finer than the rock's grid */
const noiseSlope = Fn(([p, seed]: [NV3, Node<'uint'>]) => {
    const i = floor(p).toVar()
    const f = p.sub(i).toVar()
    const w = f.mul(f).mul(float(3.0).sub(f.mul(2.0))).toVar()
    const steep = f.mul(float(1.0).sub(f)).mul(6.0)
    const corner = (x: number, y: number, z: number): NF => integerHash(i.x.add(x), i.y.add(y), i.z.add(z), seed).toVar()
    const [a, b, c, d] = [corner(0, 0, 0), corner(1, 0, 0), corner(0, 1, 0), corner(1, 1, 0)]
    const [e, g, h, k] = [corner(0, 0, 1), corner(1, 0, 1), corner(0, 1, 1), corner(1, 1, 1)]
    return steep.mul(vec3(
        mix(mix(b.sub(a), d.sub(c), w.y), mix(g.sub(e), k.sub(h), w.y), w.z),
        mix(mix(c.sub(a), d.sub(b), w.x), mix(h.sub(e), k.sub(g), w.x), w.z),
        mix(mix(e.sub(a), g.sub(b), w.x), mix(h.sub(c), k.sub(d), w.x), w.y),
    ))
})

// Lattice cells per quad unit at the coarsest grain, where the sampled grid runs out of detail
const GRAIN_CELLS = 20
const GRAIN_OCTAVES = 4
// Art pixels per lattice cell where grain starts to show, and where it is full
const GRAIN_START = 5
const GRAIN_FULL = 11

const roughen = (normal: NV3, at: NV3, u: RockUniforms): NV3 => {
    const rough = vec3(normal).toVar()
    for (let octave = 0; octave < GRAIN_OCTAVES; octave += 1) {
        const cells = GRAIN_CELLS * 2 ** octave
        const weight = u.pixels.div(cells).sub(GRAIN_START).div(GRAIN_FULL - GRAIN_START).clamp(0.0, 1.0).mul(u.grain).toVar()
        If(weight.greaterThan(0.0), () => {
            rough.subAssign(noiseSlope(at.add(4.0).mul(cells), u.hashSeed.add(uint(octave + 101))).mul(weight))
        })
    }
    return rough
}

// Quad units out from the surface
const SHADOW_STEPS = [0.03, 0.055, 0.085, 0.12, 0.165, 0.22, 0.29]

const createVolume = (data: Uint8Array<ArrayBuffer>, side: number): Data3DTexture => {
    const volume = new Data3DTexture(data, side, side, side)
    volume.format = RedFormat
    volume.minFilter = volume.magFilter = LinearFilter
    volume.unpackAlignment = 1
    volume.needsUpdate = true
    return volume
}

const emptyVolume = createVolume(new Uint8Array(1), 1)

const createMaterial = (u: RockUniforms) => {
    const surface = attribute<'vec4'>('surface', 'vec4')
    const turned = u.turn.mul(positionGeometry).mul(u.fit)
    const position = varying(turned, 'vRockPosition')
    const normal = varying(surface.xyz, 'vRockNormal')
    const at = varying(positionGeometry, 'vRockPoint')
    const cavity = varying(surface.w, 'vRockCavity')
    const volume = texture3D(emptyVolume, vec3(0.0), int(0))

    // 0 in the open to 1 in shade, from the tightest gap between ray and rock
    const shadow = (toLight: NV3, out: NV3): NF => {
        const way = u.unturn.mul(toLight).toVar()
        const gap = float(1.0).toVar()
        for (const far of SHADOW_STEPS) {
            const p = at.add(out.mul(0.012)).add(way.mul(far)).add(0.5).mul(u.toVolume)
            const clear = float(0.5).sub(volume.sample(p).level(int(0)).x).mul(2 * SHADOW_BAND / 1.6)
            gap.assign(min(gap, clear.div(far)))
        }
        return float(0.5).sub(gap.mul(5.0)).clamp(0.0, 1.0)
    }

    const material = new MeshBasicNodeMaterial()
    material.vertexNode = Fn(() => flattenToPlane(turned))()
    material.fragmentNode = Fn(() => {
        const out = normalize(normal).toVar()
        const facing = normalize(u.turn.mul(roughen(out, at, u))).toVar()
        const raw = vec2(position.x.add(0.5), float(0.5).sub(position.y)).toVar()
        const between = ([alone, crowded]: readonly [number, number]): NF => mix(alone, crowded, u.crowding)
        const height = between(LIGHT_HEIGHT).toVar()
        const firstBorder = between(FIRST_BORDER).mul(TURN_SPAN).toVar()
        const secondBorder = between(SECOND_BORDER).mul(TURN_SPAN).toVar()
        const away = (place: NV2): NF => {
            const toLight = normalize(vec3(place.x.sub(0.5), float(0.5).sub(place.y), height).sub(position)).toVar()
            const turnedAway = float(0.5).sub(dot(facing, toLight).mul(0.5)).mul(TURN_SPAN).toVar()
            // Rock past the dark edge needs no shadow
            If(turnedAway.lessThan(secondBorder), () => { turnedAway.addAssign(shadow(toLight, out).mul(SHADOW_DEPTH)) })
            return turnedAway
        }
        const light = createLighting(raw, raw, u.pixels, u.rig, 'plain', false, { away, seam: SEAM, softest: SOFTEST })
        const hollow = cavity.sub(0.5).toVar()
        const tone = light.distance.add(max(hollow, 0.0).mul(HOLLOW)).add(min(hollow, 0.0).mul(RIDGE)).toVar()
        const color = vec4(u.colors[1]!).toVar()
        If(tone.lessThan(firstBorder), () => { color.assign(u.colors[0]!) })
        If(tone.greaterThan(secondBorder), () => { color.assign(u.colors[2]!) })
        return vec4(light.shade(color.xyz), 1.0)
    })()
    return { material, volume }
}

const createGeometry = (positions: Float32Array, surface: Float32Array, index: BufferAttribute): BufferGeometry => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('surface', new BufferAttribute(surface, 4))
    geometry.setIndex(index)
    geometry.boundingSphere = new Sphere(new Vector3(), 1)
    return geometry
}

const PEBBLE_RADIUS = 0.36

/* Stands in until the first rock arrives, and compiles the shader meanwhile. */
const createPebble = (): BufferGeometry => {
    const sphere = new SphereGeometry(1, 48, 32)
    const directions = sphere.getAttribute('position').array
    const surface = new Float32Array(directions.length / 3 * 4).fill(0.5)
    for (let corner = 0; corner < directions.length / 3; corner += 1) {
        for (let axis = 0; axis < 3; axis += 1) surface[corner * 4 + axis] = directions[corner * 3 + axis]!
    }
    return createGeometry(Float32Array.from(directions, (value) => value * PEBBLE_RADIUS), surface, sphere.getIndex()!)
}

export type AfterBuilds = (meshes: readonly Mesh[], free: () => void) => void

export const createRockMesh = (u: RockUniforms, afterBuilds: AfterBuilds = (_, free) => { free() }) => {
    const { material, volume } = createMaterial(u)
    const mesh = new Mesh(createPebble(), material)
    mesh.frustumCulled = false
    const freeVolume = (): void => { if (volume.value !== emptyVolume) volume.value.dispose() }

    const setRock = (rock: BuiltRock, seed: number): void => {
        // A shader build uploads the geometry it started with
        const outgoing = mesh.geometry
        mesh.geometry = createGeometry(rock.positions, rock.surface, new BufferAttribute(rock.index, 1))
        afterBuilds([mesh], () => { outgoing.dispose() })

        freeVolume()
        volume.value = createVolume(rock.shadow, rock.shadowSide)

        u.fit.value = rock.fit
        u.toVolume.value = 1 - 0.5 / rock.shadowSide
        u.hashSeed.value = seed >>> 0
    }
    return { mesh, setRock, freeVolume }
}
