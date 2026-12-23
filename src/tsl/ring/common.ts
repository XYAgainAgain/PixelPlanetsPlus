import { AddEquation, CustomBlending, MeshBasicNodeMaterial, OneFactor, Vector2, Vector3, Vector4, type Node } from 'three/webgpu'
import { If, dot, float, floor, length, max, mod, select, uniform, vec2 } from 'three/tsl'
import type { NF, NV2, NV3 } from '../common'
import { MAX_LIGHTS, createLightRig, type DitherModeUniform, type LightSource } from '../lightRig'
import { bayer2, createLighting, ditherRank, type Lighting } from '../lighting'

export type PeerShadow = (cell: NV2, point: NV3, toLight: NV3, reach: NF, light: number) => NF

/* What the ring's shaders share with the frame. One fragment is one art pixel unless the live view caps its target. */
export const createScene = () => ({
    // Fragments across the planet's quad
    pixels: uniform(100),
    // Of the solid body, in quad widths
    radius: uniform(0.5),
    // Fragment where the planet's quad starts, from the top left
    origin: uniform(new Vector2()),
    // 1 when the planet hides what is behind it
    solid: uniform(1),
    // Half the depth the picture holds, in quad widths
    depth: uniform(10),
    peerShadows: [] as PeerShadow[],
    rig: createLightRig(),
    // Each light's real position, in planet widths from the planet's center: x right, y up, z toward the viewer
    lights: Array.from({ length: MAX_LIGHTS }, () => uniform(new Vector3(0, 0, 1))),
    // The same before the standoffs move it, for what must change smoothly as a light crosses the ring's plane
    handles: Array.from({ length: MAX_LIGHTS }, () => uniform(new Vector3(0, 0, 1))),
})
export type SceneUniforms = ReturnType<typeof createScene>

// Planet widths a light sits in front of the picture plane
const LIGHT_HEIGHT = 0.55
// Planet widths a light keeps from the ring's midplane and from the planet's surface
const PLANE_STANDOFF = 0.02
const SURFACE_STANDOFF = 0.05

/* Where a handle's light sits in the scene, off the ring's plane and out of the planet. */
export const lightPlace = ([x, y]: readonly [number, number], pole: readonly [number, number, number], radius: number): Vector3 => {
    const at = new Vector3(x, -y, LIGHT_HEIGHT)
    const normal = new Vector3(...pole)
    const height = at.dot(normal)
    // Math.sign(0) is 0, and a light in the plane must pick a side.
    if (Math.abs(height) < PLANE_STANDOFF) at.addScaledVector(normal, (height < 0 ? -PLANE_STANDOFF : PLANE_STANDOFF) - height)
    const least = radius + SURFACE_STANDOFF
    if (at.length() < least) at.setLength(least)
    return at
}

/* Takes the rig's working lights, in its order. Slots with no light keep their old place; their power is 0. */
export const writeLightPlaces = ({ lights, handles }: SceneUniforms, working: readonly LightSource[], pole: readonly [number, number, number], radius: number): void => {
    working.forEach(({ position }, i) => {
        lights[i]?.value.copy(lightPlace(position, pole, radius))
        handles[i]?.value.set(position[0], -position[1], LIGHT_HEIGHT)
    })
}

/* The planet's pixel grid continued outward, in planet widths from its center. Planets read each pixel at its top left corner. */
export const gridPoint = (cell: NV2, pixels: NF): NV2 => {
    const at = cell.div(pixels).sub(0.5)
    return vec2(at.x, at.y.negate())
}

// Each ring's pattern starts elsewhere, or two half-solid rings would fill the same pixels.
const PATTERN_SHIFT = [[0, 0], [1, 0], [2, 1]] as const

/* How solid a point must be to show in this art pixel, 0–1. */
export const coverThreshold = (cell: NV2, mode: DitherModeUniform, ring: number): NF => {
    // Floored, since a capped live frame puts the planet at a fractional fragment and the checker's parity needs whole cells.
    const at = mod(floor(cell).add(vec2(...PATTERN_SHIFT[ring % 3]!)), 8.0).toVar()
    const checker = select(mod(at.x.add(at.y), 2.0).lessThan(0.5), 0.33, 0.67)
    const b4 = bayer2(at).add(bayer2(at.mul(0.5)).mul(0.25)).toVar()
    const b8 = b4.add(bayer2(at.mul(0.25)).mul(1 / 16))
    return select(mode.lessThan(0.5), float(0.5), select(mode.lessThan(1.5), checker, select(mode.lessThan(2.5), b4.add(1 / 32), b8.add(1 / 128))))
}

/* Art pixels inside the planet's shadow cone from a light at `reach` along `toLight`, negative outside. `slope` is dz per planet width across the picture on the ring's surface. */
export const umbraDepth = (point: NV3, toLight: NV3, reach: NF, radius: NF, slope: NV2, texel: NF): NF => {
    const behind = dot(point, toLight).negate().toVar()
    const off = point.add(toLight.mul(behind)).toVar()
    const aside = length(off).toVar()
    const outward = off.div(max(aside, 1e-6)).toVar()
    // The ray pivots on the light, so the gap it passes the planet by moves slower than the point: the cone widens.
    const pivot = float(1.0).sub(behind.div(reach))
    const perPixel = length(vec2(outward.x.add(outward.z.mul(slope.x)), outward.y.add(outward.z.mul(slope.y)))).mul(texel).mul(pivot)
    return select(behind.greaterThan(0.0).and(behind.lessThan(reach)), radius.sub(aside).div(max(perPixel, texel.mul(0.05))), -1e4)
}

// Light distance per palette step, and the share of a step that dithers
export const PALETTE_STEPS = 6
const DITHERED = 0.5
// The shadow's edge dithers across this many art pixels, or a PENUMBRA share of the planet's width if that is wider.
const SHADOW_SEAM = 4
const PENUMBRA = 0.04
/* The depth in umbraDepth's units where a pixel of this dither rank falls into the planet's shadow. */
export const shadowCut = (rank: NF, pixels: NF, penumbra = PENUMBRA): NF => rank.sub(0.5).mul(max(pixels.mul(penumbra), SHADOW_SEAM))
// The shadow sits a step past the lit ring and never under the floor; a flat push would clamp it to the darkest swatch.
const UMBRA_STEP = 0.12
const UMBRA_FLOOR = 0.75

/* `umbra` replaces UMBRA_FLOOR for a style whose palette ramp differs, and `penumbra` replaces PENUMBRA. */
export interface RingLook { dithered?: number, umbra?: number, penumbra?: number }

export const peerCoverage = (scene: SceneUniforms, cell: NV2, point: NV3, toLight: NV3, reach: NF, light: number): NF => {
    const covered = float(0).toVar()
    for (const shadow of scene.peerShadows) covered.addAssign(shadow(cell, point, toLight, reach, light))
    return covered
}

/* Lighting for a point of a ring. `turned` is how far it faces away from a light, 0–1 or a little past it; `toHandle` points at the light before its standoffs. */
export const lightPoint = (
    cell: NV2, point: NV3, scene: SceneUniforms, slope: NV2, turned: (toLight: NV3, toHandle: NV3) => NF, look: RingLook,
): Lighting => {
    const { dithered = DITHERED, umbra = UMBRA_FLOOR, penumbra } = look
    const raw = cell.add(0.5).div(scene.pixels).toVar()
    const texel = float(1.0).div(scene.pixels).toVar()
    const rank = ditherRank(raw, scene.pixels, scene.rig.ditherMode).toVar()
    const away = (_place: NV2, slot: number): NF => {
        const toward = scene.lights[slot]!.sub(point).toVar()
        // A light can sit inside a thick ring's body, so a point can meet it.
        const reach = max(length(toward), 1e-4).toVar()
        const toLight = toward.div(reach).toVar()
        const handle = scene.handles[slot]!.sub(point).toVar()
        const lit = max(turned(toLight, handle.div(max(length(handle), 1e-4))), 0.0).toVar()
        const shaded = umbraDepth(point, toLight, reach, scene.radius, slope, texel).greaterThanEqual(shadowCut(rank, scene.pixels, penumbra))
        const covered = peerCoverage(scene, cell, point, toLight, reach, slot)
        return select(shaded.or(covered.greaterThan(0)), max(lit.add(UMBRA_STEP), umbra), lit)
    }
    return createLighting(raw, raw, scene.pixels, scene.rig, 'plain', false, { away, seam: 2 * dithered / PALETTE_STEPS, softest: 0.7 })
}

/* Reads a palette at a whole or fractional index, brightest first. */
export const paletteAt = (colors: readonly Node<'vec4'>[], index: NF): Node<'vec4'> => {
    const color = colors[0]!.toVar()
    colors.slice(1).forEach((next, i) => { If(index.greaterThanEqual(i + 1), () => { color.assign(next) }) })
    return color
}
export const paletteIndex = (value: NF): NF => floor(value.mul(PALETTE_STEPS))

export const createPalette = () => Array.from({ length: PALETTE_STEPS }, () => uniform(new Vector4(1, 1, 1, 1)))
export const writePalette = (colors: ReturnType<typeof createPalette>, hexes: readonly string[]): void => {
    hexes.forEach((hex, i) => {
        const value = parseInt(hex.slice(1), 16)
        colors[i]?.value.set((value >> 16) / 255, (value >> 8 & 255) / 255, (value & 255) / 255, 1)
    })
}
/* Rings add their shadows up. The target's 8 bits cap the sum at full shade. */
export const createShadowMaterial = (): MeshBasicNodeMaterial => Object.assign(
    new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false }),
    { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor })
