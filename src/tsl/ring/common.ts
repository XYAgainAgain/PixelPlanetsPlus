import { AddEquation, CustomBlending, MeshBasicNodeMaterial, OneFactor, Vector2, Vector3, Vector4, type Node } from 'three/webgpu'
import { If, dot, float, floor, length, max, mod, select, uniform, vec2 } from 'three/tsl'
import type { NF, NV2, NV3, UF } from '../common'
import { MAX_LIGHTS, createLightRig, type DitherModeUniform, type LightSource } from '../lightRig'
import { bayer2, createLighting, ditherRank, type Lighting } from '../lighting'
import type { HostBody } from './spec'

export type PeerShadow = (cell: NV2, point: NV3, toLight: NV3, reach: NF, light: number) => NF

/* Host loops, then host turns */
export type RingClock = readonly [number, number]

export interface StarHost {
    body: () => HostBody
    /* For a ring with a set speed, then one that matches the star. Neither jumps when the star's loop changes. */
    clocks: (phase: number) => RingClock
    // Hex
    color: () => string
    // At art pixels from the center, y down. x: the surface's height in art pixels, y: 1 where the star covers it
    face: (middle: NV2) => NV2
    depth: UF
}

/* One fragment is one art pixel unless the live view caps its target */
export const createScene = ({ face, depth }: Partial<Pick<StarHost, 'face' | 'depth'>> = {}) => ({
    // Set only around a star, where it picks the star's light over the rig's
    face,
    // Art pixels per fragment
    step: uniform(1),
    // Fragments across the planet's quad
    pixels: uniform(100),
    // The host's, in quad widths; a star counts at its widest
    radius: uniform(0.5),
    // Fragment where the planet's quad starts, from the top left
    origin: uniform(new Vector2()),
    // Half the depth the picture holds, in quad widths
    depth: depth ?? uniform(10),
    peerShadows: [] as PeerShadow[],
    rig: createLightRig(),
    // In planet widths from the planet's center: x right, y up, z toward the viewer
    lights: Array.from({ length: MAX_LIGHTS }, () => uniform(new Vector3(0, 0, 1))),
    // The same before the standoffs, for what must change smoothly as a light crosses the ring's plane
    handles: Array.from({ length: MAX_LIGHTS }, () => uniform(new Vector3(0, 0, 1))),
})
export type SceneUniforms = ReturnType<typeof createScene>

// Planet widths in front of the picture plane
const LIGHT_HEIGHT = 0.55
// Planet widths from the ring's midplane, then from the planet's surface
const PLANE_STANDOFF = 0.02
const SURFACE_STANDOFF = 0.05

export const lightPlace = ([x, y]: readonly [number, number], pole: readonly [number, number, number], radius: number): Vector3 => {
    const at = new Vector3(x, -y, LIGHT_HEIGHT)
    const normal = new Vector3(...pole)
    const height = at.dot(normal)
    // Math.sign(0) is 0, and a light in the plane must pick a side
    if (Math.abs(height) < PLANE_STANDOFF) at.addScaledVector(normal, (height < 0 ? -PLANE_STANDOFF : PLANE_STANDOFF) - height)
    const least = radius + SURFACE_STANDOFF
    if (at.length() < least) at.setLength(least)
    return at
}

export const writeLightPlaces = ({ lights, handles }: SceneUniforms, working: readonly LightSource[], pole: readonly [number, number, number], radius: number): void => {
    working.forEach(({ position }, i) => {
        lights[i]?.value.copy(lightPlace(position, pole, radius))
        handles[i]?.value.set(position[0], -position[1], LIGHT_HEIGHT)
    })
}

/* Planet widths from the center, y up. Planets read each pixel at its top left corner. */
export const gridPoint = (cell: NV2, pixels: NF): NV2 => {
    const at = cell.div(pixels).sub(0.5)
    return vec2(at.x, at.y.negate())
}

/* Planet widths toward the viewer; −depth where the star doesn't cover the pixel */
export const starHeight = ({ face, pixels, step, depth }: SceneUniforms, cell: NV2): NF => {
    // On the star's art grid, so the ring meets the star's edge even in a capped live frame
    const at = face!(floor(cell.add(0.5).sub(pixels.mul(0.5)).mul(step))).toVar()
    return select(at.y.greaterThan(0.5), at.x.div(pixels.mul(step)), depth.negate())
}

// Offset per ring, or two half-solid rings fill the same pixels
const PATTERN_SHIFT = [[0, 0], [1, 0], [2, 1]] as const

export const coverThreshold = (cell: NV2, mode: DitherModeUniform, ring: number): NF => {
    // Floored: a capped live frame puts the planet at a fractional fragment, and the checker needs whole cells
    const at = mod(floor(cell).add(vec2(...PATTERN_SHIFT[ring % 3]!)), 8.0).toVar()
    const checker = select(mod(at.x.add(at.y), 2.0).lessThan(0.5), 0.33, 0.67)
    const b4 = bayer2(at).add(bayer2(at.mul(0.5)).mul(0.25)).toVar()
    const b8 = b4.add(bayer2(at.mul(0.25)).mul(1 / 16))
    return select(mode.lessThan(0.5), float(0.5), select(mode.lessThan(1.5), checker, select(mode.lessThan(2.5), b4.add(1 / 32), b8.add(1 / 128))))
}

/* Art pixels inside the planet's shadow cone, negative outside. `slope` as in surfaceSlope, shaderRing.ts. */
export const umbraDepth = (point: NV3, toLight: NV3, reach: NF, radius: NF, slope: NV2, texel: NF): NF => {
    const behind = dot(point, toLight).negate().toVar()
    const off = point.add(toLight.mul(behind)).toVar()
    const aside = length(off).toVar()
    const outward = off.div(max(aside, 1e-6)).toVar()
    // The ray pivots on the light, so its gap past the planet moves slower than the point: the cone widens
    const pivot = float(1.0).sub(behind.div(reach))
    const perPixel = length(vec2(outward.x.add(outward.z.mul(slope.x)), outward.y.add(outward.z.mul(slope.y)))).mul(texel).mul(pivot)
    return select(behind.greaterThan(0.0).and(behind.lessThan(reach)), radius.sub(aside).div(max(perPixel, texel.mul(0.05))), -1e4)
}

// Steps per unit of light distance, then the share of a step that dithers
export const PALETTE_STEPS = 6
const DITHERED = 0.5
// Art pixels the shadow's edge dithers across, or PENUMBRA of the planet's width if that is wider
const SHADOW_SEAM = 4
const PENUMBRA = 0.04
/* In umbraDepth's units, where a pixel of this dither rank falls into shadow */
export const shadowCut = (rank: NF, pixels: NF, penumbra = PENUMBRA): NF => rank.sub(0.5).mul(max(pixels.mul(penumbra), SHADOW_SEAM))
// The shadow sits a step past the lit ring and at least at the floor; a flat push clamps it to the darkest swatch
const UMBRA_STEP = 0.12
const UMBRA_FLOOR = 0.75

export interface RingLook { dithered?: number, umbra?: number, penumbra?: number }

export const peerCoverage = (scene: SceneUniforms, cell: NV2, point: NV3, toLight: NV3, reach: NF, light: number): NF => {
    const covered = float(0).toVar()
    for (const shadow of scene.peerShadows) covered.addAssign(shadow(cell, point, toLight, reach, light))
    return covered
}

// Light distance added from the star's edge to very far away
const STARLIGHT_FALL = 0.6
export const starlight = (cell: NV2, point: NV3, scene: SceneUniforms, turned: (toLight: NV3) => NF, seam: number): Lighting => {
    const rank = ditherRank(cell.add(0.5).div(scene.pixels), scene.pixels, scene.rig.ditherMode).toVar()
    const reach = max(length(point), 1e-4).toVar()
    const fall = float(1.0).sub(scene.radius.div(reach)).mul(STARLIGHT_FALL)
    return {
        distance: max(turned(point.div(reach).negate()).add(fall).add(float(0.5).sub(rank).mul(seam)), 0.0).toVar(),
        mean: float(0.0),
        rank,
        shade: (color) => color.mul(scene.rig.single.xyz),
    }
}

/* `turned` is how far the point faces away from a light, 0–1 or a little past. `toHandle` ignores the light's standoffs. */
export const lightPoint = (
    cell: NV2, point: NV3, scene: SceneUniforms, slope: NV2, turned: (toLight: NV3, toHandle: NV3) => NF, look: RingLook,
): Lighting => {
    const { dithered = DITHERED, umbra = UMBRA_FLOOR, penumbra } = look
    // Offset so the inner rim lands on the first swatches
    if (scene.face) return starlight(cell, point, scene, (toLight) => turned(toLight, toLight).sub(0.58), dithered / PALETTE_STEPS)
    const raw = cell.add(0.5).div(scene.pixels).toVar()
    const texel = float(1.0).div(scene.pixels).toVar()
    const rank = ditherRank(raw, scene.pixels, scene.rig.ditherMode).toVar()
    const away = (_place: NV2, slot: number): NF => {
        const toward = scene.lights[slot]!.sub(point).toVar()
        // A point in a thick ring can meet the light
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
/* Shadows add up, and the target's 8 bits cap the sum at full shade */
export const createShadowMaterial = (): MeshBasicNodeMaterial => Object.assign(
    new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false }),
    { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor })
