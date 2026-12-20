import {
    Fn, If, cameraProjectionMatrix, clamp, distance, exp2, float, floor, fract, int, ivec2, log2, max, min, mix, mod, modelViewMatrix,
    pow, screenCoordinate, screenSize, select, vec2, vec3, vec4, vertexStage,
} from 'three/tsl'
import type { NF, NV2, NV3 } from './common'
import { FALLOFF, type DitherModeUniform, type LightRig } from './lightRig'

// Art px of a border's dither at the default focus
const SEAM_TEXELS = 2
// At the softest focus, in quad units
const SOFTEST_WIDTH = 0.24
// Quad units; every layer is at its darkest well before this
const DARKEST = 4
// Quad units added to a light's distance where a ring shades it
const RING_SHADOW_DEPTH = 0.5
const TINT_STEPS = 16
// Share of each color step that dithers; 1 would pattern the whole planet
const STEP_DITHER = 0.4
const MOST_STOPS = 2
// Per stop of overexposure: brightening, then the share mixed toward white
const GAIN_PER_STOP = 0.18
const WASH_PER_STOP = 0.25

/* For a camera-facing quad. Not dFdx(): a derivative makes these layers 2–3× slower in WebGL on a Mac. */
const quadFragments = (): NF => {
    const toClip = cameraProjectionMatrix.mul(modelViewMatrix)
    const edge = toClip.mul(vec4(1.0, 0.0, 0.0, 0.0)).x.div(toClip.mul(vec4(0.0, 0.0, 0.0, 1.0)).w)
    return vertexStage(edge.mul(screenSize.x).mul(0.5))
}

export const bayer2 = (p: NV2): NF => {
    const c = floor(p)
    return fract(c.x.mul(0.5).add(c.y.mul(c.y).mul(0.75)))
}

/* x: texel rank 0–1 (0.5 with dither off); y: the rank squeezed for rounding colors. raw is the uv before pixelize.
   One texel per fragment must read the art grid: a fragment grid shifts with the frame margin. */
const ditherThreshold = (raw: NV2, pixels: NF, mode: DitherModeUniform, cropOffset?: NF) => Fn(() => {
    const texelsPerFragment = pixels.div(quadFragments())
    // The star's disc sits half a texel off its frame at odd Pixels; the nudge keeps fragments off a cell edge
    const texel = floor(raw.mul(pixels).add(0.01))
    const fragment = floor(screenCoordinate.xy)
    const screenCell = cropOffset ? fragment.add(cropOffset) : fragment
    const cell = mod(select(texelsPerFragment.greaterThan(1.25), screenCell, texel), 8.0).toVar()
    const checker = select(mod(cell.x.add(cell.y), 2.0).lessThan(0.5), float(1.0), float(0.0))
    const b4 = bayer2(cell).add(bayer2(cell.mul(0.5)).mul(0.25)).toVar()
    const b8 = b4.add(bayer2(cell.mul(0.25)).mul(1 / 16))
    const rank = select(mode.lessThan(0.5), float(0.5),
        select(mode.lessThan(1.5), checker, select(mode.lessThan(2.5), b4.add(1 / 32), b8.add(1 / 128)))).toVar()
    return vec2(rank, rank.sub(0.5).mul(STEP_DITHER).add(0.5))
})()

export const ditherRank = (raw: NV2, pixels: NF, mode: DitherModeUniform, cropOffset?: NF): NF =>
    ditherThreshold(raw, pixels, mode, cropOffset).x

/* 'seam' dithers one side of a border across two pixels; 'plain' centers one pixel on it. 'soft' dithers only past
   the default focus and 'none' never, for layers that dither something other than distance. */
export type EdgeKind = 'seam' | 'plain' | 'soft' | 'none'

export interface Lighting {
    // Stands in for distance(uv, light): smaller is brighter
    distance: NF
    // Light distance weighted toward the dominant light; built only with `withMean`
    mean: NF
    rank: NF
    shade: (paletteColor: NV3) => NV3
}

/* For a body with a real surface: away replaces distance on the quad, and the dither widths use the same units. `slot` is the rig's 0–2. */
export interface SurfaceLight {
    away: (place: NV2, slot: number) => NF
    seam: number
    softest: number
}

/* Call inside the layer's Fn at the point where it samples its light, with every uv frozen. `raw` must span the planet's quad 0–1 for a ring shadow. */
export const createLighting = (
    uv: NV2, raw: NV2, pixels: NF, rig: LightRig, edge: EdgeKind, withMean = false, surface: SurfaceLight | null = null, ringShadowed = true,
): Lighting => {
    const threshold = ditherThreshold(raw, pixels, rig.ditherMode).toVar()
    const seam = (surface ? float(surface.seam) : float(SEAM_TEXELS).div(pixels)).toVar()
    // At 8 pixels or fewer the default seam is the wider one; a softer focus must not narrow it
    const softest = max(surface?.softest ?? SOFTEST_WIDTH, seam).toVar()
    const [a, b, c] = rig.slots as [LightRig['slots'][number], LightRig['slots'][number], LightRig['slots'][number]]
    const combined = float(DARKEST).toVar()
    const mean = float(0.0).toVar()
    const tint = vec3(1.0).toVar()
    const sum = float(0.0).toVar()

    const map = ringShadowed ? rig.ringShadow : null
    const shading = rig.ringShadowSide.greaterThan(0.0)
    const shade = map ? vec4(0.0).toVar() : null
    if (map && shade) {
        const at = floor(raw.mul(rig.ringShadowSide).add(rig.ringShadowFrom)).toVar()
        const onPlanet = raw.x.greaterThanEqual(0.0).and(raw.y.greaterThanEqual(0.0)).and(raw.x.lessThan(1.0)).and(raw.y.lessThan(1.0))
        If(shading.and(onPlanet), () => { shade.assign(map.load(ivec2(int(at.x), int(at.y)))) })
    }
    const shadedBy = new Map(shade ? [[a, shade.x], [b, shade.y], [c, shade.z]] as const : [])

    const lightDistance = (slot: typeof a): NF => {
        const { place, color } = slot
        const reach = surface ? surface.away(place.xy, rig.slots.indexOf(slot)) : distance(uv, place.xy)
        const shaded = shadedBy.get(slot)
        // The select keeps an unshaded distance bit for bit, whatever the compiler fuses.
        const toLight = shaded ? select(shading, reach.add(shaded.mul(RING_SHADOW_DEPTH)), reach) : reach
        if (edge === 'none') return toLight.toVar()
        const width = place.w.mul(seam).add(color.w.mul(softest))
        const halfExtra = color.w.mul(softest.sub(seam)).mul(0.5)
        const offset = edge === 'seam'
            ? halfExtra.sub(threshold.x.mul(width))
            : float(0.5).sub(threshold.x).mul(edge === 'soft' ? halfExtra.mul(2.0) : width.mul(0.5).add(halfExtra))
        return max(toLight.add(offset), 0.0).toVar()
    }

    If(a.place.z.greaterThan(0.0), () => {
        If(b.place.z.lessThanEqual(0.0), () => {
            // One light inverts exactly, so its falloff serves only the exposure
            const d = lightDistance(a)
            combined.assign(clamp(d.add(rig.single.w), 0.0, DARKEST))
            // One light tints evenly; color steps would only pattern the planet
            tint.assign(rig.single.xyz)
            if (withMean) mean.assign(d)
            sum.assign(exp2(d.mul(-FALLOFF)).mul(a.place.z))
        }).Else(() => {
            // Sums are relative to the strongest light, so faint or distant light never reaches float32's limits
            const measure = (slot: typeof a) => {
                const d = lightDistance(slot)
                return { d, level: log2(slot.place.z).sub(d.mul(FALLOFF)).toVar() }
            }
            const first = measure(a)
            const second = measure(b)
            const strongest = max(first.level, second.level).toVar()
            const third = { d: float(0.0).toVar(), level: float(0.0).toVar() }
            If(c.place.z.greaterThan(0.0), () => {
                const { d, level } = measure(c)
                third.d.assign(d)
                third.level.assign(level)
                strongest.assign(max(strongest, level))
            })

            const scaled = float(0.0).toVar()
            const cubes = float(0.0).toVar()
            const rgb = vec3(0.0).toVar()
            const add = (slot: typeof a, { d, level }: ReturnType<typeof measure>): void => {
                const w = exp2(level.sub(strongest)).toVar()
                const cube = w.mul(w).mul(w).toVar()
                scaled.addAssign(w)
                cubes.addAssign(cube)
                rgb.addAssign(slot.color.xyz.mul(w))
                if (withMean) mean.addAssign(d.mul(cube))
            }
            add(a, first)
            add(b, second)
            If(c.place.z.greaterThan(0.0), () => { add(c, third) })

            const energy = mix(float(1.0), scaled, rig.overlap)
            combined.assign(clamp(log2(energy).add(strongest).mul(-1 / FALLOFF), 0.0, DARKEST))
            sum.assign(mix(float(1.0), scaled, min(rig.overlap.mul(2.0), 1.0)).mul(exp2(strongest)))
            // Not the sum, which mixes like paint: the largest channel keeps red plus blue a full magenta
            const hue = rgb.div(max(rgb.x, max(rgb.y, rgb.z)))
            // The palette holds display values, so the linear tint is encoded first
            const encoded = pow(mix(vec3(1.0), hue, rig.tintStrength), vec3(1 / 2.2))
            tint.assign(min(floor(encoded.mul(TINT_STEPS).add(threshold.y)).div(TINT_STEPS), vec3(1.0)))
            if (withMean) mean.divAssign(cubes)
        })
    })

    // Dithered half stops past full strength; the 1e-30 floor keeps log2 off 0 with no light
    const over = clamp(log2(max(sum, 1e-30)).add(rig.exposure.x), 0.0, MOST_STOPS)
    const level = floor(over.mul(2.0).add(threshold.y)).mul(0.5).toVar()

    return {
        distance: combined,
        mean,
        rank: threshold.x,
        shade: (paletteColor) => mix(
            min(paletteColor.mul(tint).mul(level.mul(rig.exposure.y).mul(GAIN_PER_STOP).add(1.0)), vec3(1.0)),
            vec3(1.0), level.mul(rig.exposure.z).mul(WASH_PER_STOP)),
    }
}
