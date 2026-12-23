import type { UniformNode, Vector4 } from 'three/webgpu'
import {
    If, abs, atan, clamp, cos, cross, dot, float, floor, fract, length, max, min, mix, normalize, pow, select, sin, smoothstep, sqrt, step, vec2, vec3,
} from 'three/tsl'
import type { NF, NV2, NV3, UF, UV3 } from '../common'
import { paletteIndex, peerCoverage, shadowCut, umbraDepth, type RingLook, type SceneUniforms } from './common'
import { bounce, createField, type Field, type FieldUniforms } from './noise'
import { RIM_PADS, STRANDS, type SheetStyle } from './spec'

export interface StyleUniforms extends FieldUniforms {
    width: UF
    density: UF
    scale: UF
    detail: UF
    // How far it is from flat to a torus, 0–1
    round: UF
    half: UF
    texel: UF
    artTexel: UF
    along: UV3
    pole: UV3
    braidBeats: UF
    winds: UniformNode<'vec4', Vector4>[]
    starts: UniformNode<'vec4', Vector4>[]
    churns: UniformNode<'vec4', Vector4>[]
    fit: UF
}

/* A point inside the ring. */
export interface Place {
    radius: NF
    turn: NF
    // 0 at the inner rim to 1 at the outer, and past them through a style's pad
    across: NF
    // -1 to 1 through the ring's height
    height: NF
    // Planet widths of radius that one art pixel covers here
    blur: NF
    sheet: NF
    // Planet widths above the ring's middle
    lift: NF
    plane: NV2
    shadow: boolean
}

export interface GlintInput {
    at: NV3
    across: NV3
    cell: NV2
    frag: NV2
    tiled: NF
    dark: NF
    lean: NV2
    rank: NF
    scene: SceneUniforms
}

/* Both 0–1. `packed` makes up for a style that only fills part of the ring's height. */
export interface Matter { solid: NF, dark: () => NF, packed?: NF }
export interface Style extends RingLook {
    steps: number
    // A thick ring is `steps` thin sheets, for a style made of separate pieces that a step could miss.
    sheeted?: boolean
    matter: (place: Place) => Matter
    // Palette position from the darkness and the light's distance, for a style with a separate rule
    pick?: (dark: NF, light: NF) => NF
    // Returns 1 when this single art pixel catches a light and flashes to the brightest swatch.
    glint?: (input: GlintInput) => NF
    // Widths of the body past each rim, from RIM_PADS
    pad?: number
}

// Fades a pattern out as its cells shrink below the art pixels, where it would only shimmer.
const visible = (cell: NF, blur: NF): NF => clamp(cell.div(blur).sub(0.6).mul(1.2), 0.0, 1.0)
// Fades a ringlet or streak under 1.5 art pixels wide, whose edges would crawl as the ring turns.
const wideEnough = (width: NF, blur: NF): NF => clamp(width.div(blur).sub(1.0).mul(2.0), 0.0, 1.0)
const centered = (value: NF): NF => value.sub(0.5)

// COARSEST_CELL in spec.ts mirrors the largest turning cells of Classic, Bands, and Dust.
// Through a thick ring the finest layer only averages out, so it drops away.
const layered = (u: StyleUniforms, field: Field, place: Place, cell: NF, aspect: number, salt: number, octaves: number, rough: NF, coarseOnly = false): NV2 => {
    const sum = vec2(0.0).toVar()
    const total = float(0.0).toVar()
    for (let i = 0; i < octaves; i += 1) {
        const size = cell.mul(0.5 ** i)
        const weight = i === 0 ? float(1.0) : pow(rough, i).mul(visible(size, place.blur)).mul(i > 1 || coarseOnly ? float(1.0).sub(u.round) : 1.0).toVar()
        if (i === 0) {
            sum.addAssign(field.smooth(place.radius, size, aspect, salt, place.lift).sub(0.5))
            total.addAssign(1.0)
        } else {
            If(weight.greaterThan(0.01), () => {
                sum.addAssign(field.smooth(place.radius, size, aspect, salt + i * 10, place.lift).sub(0.5).mul(weight))
                total.addAssign(weight)
            })
        }
    }
    return sum.div(total).add(0.5).toVar()
}

// Cells of the wander around a classic ring's rims
const FRAYS = 31

/* The original ring: noise under a soft profile, cut where it runs thin. */
const classic = (u: StyleUniforms): Style => ({
    steps: 3,
    umbra: 0.52,
    matter: (place) => {
        const field = createField(u, place.turn)
        const rough = layered(u, field, place, u.scale.mul(2.8), 1.0, 100, 4, mix(0.25, 0.85, u.detail)).toVar()
        // Averaging the octaves evens them out; the original's are livelier.
        const noise = centered(rough.x).mul(1.5).add(0.5)
        // The rims wander in and out, so the far ends taper.
        const frayed = place.across.add(centered(field.around(FRAYS, 190)).mul(0.3).mul(place.across)).toVar()
        const radial = length(vec2(frayed.mul(2.0).sub(1.0), place.height))
        const flatProfile = smoothstep(0.0, 0.45, frayed).mul(float(1.0).sub(smoothstep(0.55, 1.0, frayed)))
        // Thick rings fold height into the profile so the cut tapers into a rounded cross-section.
        const profile = mix(flatProfile, float(1.0).sub(smoothstep(0.1, 1.0, radial)), u.round).toVar()
        const ring = profile.mul(noise.mul(0.94)).add(centered(u.density).mul(0.75).mul(profile)).toVar()
        const rim = smoothstep(0.62, 0.8, frayed)
        return {
            solid: mix(step(0.28, ring), smoothstep(0.2, 0.4, ring), rim),
            dark: () => ring,
            packed: mix(1.0, 1.6, u.round),
        }
    },
    pick: (ring, light) => {
        const near = light.mul(1.35)
        const level = floor(ring.add(near.mul(near).mul(2.0)).mul(4.0)).div(4.0)
        return select(level.lessThanEqual(1.0), floor(level.mul(2.0)), floor(level.sub(1.0).mul(2.0)).add(3.0))
    },
})

const bands = (u: StyleUniforms): Style => ({
    steps: 4,
    matter: (place) => {
        const field = createField(u, place.turn)
        // Each edge sits somewhere in the first 70% of its cell, so a ringlet can be as thin as 0.3 cells.
        const ringletAt = (cell: NF, salt: number): NV2 => {
            const at = place.radius.sub(u.inner).div(cell).toVar()
            const index = floor(at).toVar()
            const edge = field.ringlet(index, salt).x.mul(0.7).toVar()
            const before = fract(at).lessThan(edge).toVar()
            const neighbor = field.ringlet(select(before, index.sub(1.0), index.add(1.0)), salt).x.mul(0.7)
            const width = select(before, float(1.0).add(edge).sub(neighbor), float(1.0).add(neighbor).sub(edge)).mul(cell)
            const value = field.ringlet(select(before, index.sub(1.0), index), salt + 1)
            return mix(vec2(0.5), value, visible(cell, place.blur).mul(wideEnough(width, place.blur)))
        }
        const seen = visible(u.scale, place.blur)
        const main = ringletAt(u.scale, 200).toVar()
        // In a thick ring each ringlet rises to a different height, so it reads as separate hoops.
        const rise = mix(1.0, mix(0.35, 1.0, fract(main.x.mul(7.0).add(main.y))), u.round.mul(seen))
        const low = step(abs(place.height), rise)
        const fine = u.scale.mul(0.3)
        const finer = u.scale.mul(0.1)
        const second = ringletAt(fine, 210).sub(0.5).toVar()
        const third = vec2(0.0).toVar()
        If(u.round.lessThan(0.9), () => { third.assign(ringletAt(finer, 220).sub(0.5).mul(float(1.0).sub(u.round))) })
        const zoneAt = place.across.mul(3.6).toVar()
        const zoneIndex = floor(zoneAt)
        const zone = mix(field.ringlet(zoneIndex, 230), field.ringlet(zoneIndex.add(1.0), 230), smoothstep(0.35, 0.65, fract(zoneAt))).toVar()
        const streaks = field.smooth(place.radius, u.scale.mul(1.4), 9.0, 240, place.lift).sub(0.5).mul(wideEnough(u.scale.mul(1.4), place.blur)).toVar()

        const body = main.x.mul(0.6).add(zone.x.mul(0.4))
            .add(second.x.mul(u.detail).mul(0.5)).add(third.x.mul(u.detail).mul(0.35)).add(streaks.x.mul(0.22)).toVar()
        const gap = mix(0.95, -0.12, pow(u.density, 0.75)).toVar()
        const full = body.sub(gap).div(float(1.02).sub(gap)).toVar()
        const solid = select(full.greaterThan(0.0), mix(0.3, 1.15, full.mul(mix(1.0, 2.2, u.density))), 0.0)
        const dark = (): NF => main.y.mul(0.65).add(zone.y.mul(0.35)).add(second.y.mul(u.detail).mul(0.6))
            .add(third.y.mul(u.detail).mul(0.4)).add(streaks.y.mul(0.35))
        return { solid: solid.mul(low), dark }
    },
})

// Cells around the inner and outer rims' wander
const DUST_WAVES = [11, 14] as const
// Widths from rim to rim of the swing, half each way; RIM_PADS.dust must cover the half.
const DUST_WANDER = 0.3

const dust = (u: StyleUniforms): Style => ({
    pad: RIM_PADS.dust,
    dithered: 1,
    umbra: 0.85,
    penumbra: 0.16,
    steps: 3,
    matter: (place) => {
        const field = createField(u, place.turn)
        const noise = layered(u, field, place, u.scale.mul(3.0), 2.6, 300, 3, mix(0.2, 0.85, u.detail))
        const wisps = centered(noise.x).mul(mix(0.6, 2.6, u.detail)).toVar()
        // Each rim wanders both ways around its unwandered place, so the ring keeps its average width.
        const innerShift = centered(field.around(DUST_WAVES[0], 310)).mul(DUST_WANDER).toVar()
        const outerShift = centered(field.around(DUST_WAVES[1], 320)).mul(DUST_WANDER).toVar()
        const mid = float(0.5).add(innerShift.sub(outerShift).mul(0.5))
        const halfWidth = float(0.5).sub(innerShift.add(outerShift).mul(0.5))
        const radial = length(vec2(place.across.sub(mid).div(halfWidth), place.height))
        const flatFade = smoothstep(0.0, 0.5, place.across.sub(innerShift))
            .mul(float(1.0).sub(smoothstep(0.5, 1.0, place.across.add(outerShift))))
        // Thick rings measure distance from the wandered midline in both axes, so inward lobes taper instead of ending in a wall.
        const fade = mix(flatFade, float(1.0).sub(smoothstep(0.0, 1.0, radial)), u.round).toVar()
        const solid = fade.mul(clamp(wisps.add(u.density.mul(1.5).sub(0.1)), 0.0, 1.2)).mul(mix(0.6, 1.0, u.density))
        return {
            solid,
            dark: () => float(0.5).sub(wisps.mul(0.3)).sub(fade.mul(0.22)).add(centered(noise.y).mul(0.4)),
            packed: mix(1.0, 1.6, u.round),
        }
    },
})

const TAU = 2 * Math.PI
const KINKS = 19
const DISTURBED = 3
const CROSS_WAVES = [2, 3, 1, 4, 2] as const
const BREATH_WAVES = [2, 3, 2, 1, 3] as const
const SWAY = 0.2
const BREATH = 0.1
const WANDER = 0.065
const KINK = 0.035
const SWELL = 0.3
const MIN_STRAND_PIXELS = 0.6

/* Shrink the winding until even its widest waist stays within the ring. */
export const braidFit = (scale: number, width: number, half: number, round: number, texel: number): number => {
    const thick = Math.min(scale * 0.5 / width, 0.2)
    const climb = half / width
    const minWide = texel * MIN_STRAND_PIXELS / width
    const fits = (fit: number): boolean => [1 - SWELL, 1, 1 + SWELL].every((swell) => {
        const wide = Math.max(thick * swell, minWide)
        for (let i = 0; i <= 32; i += 1) {
            const angle = i / 32 * Math.PI / 2
            const brim = 2 * (fit * (SWAY * (1 + BREATH) * Math.sin(angle) + WANDER + KINK) + wide)
            const level = fit * Math.cos(angle) * Math.max(climb - wide, 0) / climb
            if (brim > 1 || (round > 0 && brim * brim * round + level * level > 1)) return false
        }
        return true
    })
    if (fits(1)) return 1
    let [low, high] = [0, 1]
    for (let i = 0; i < 14; i += 1) {
        const middle = (low + high) / 2
        if (fits(middle)) low = middle
        else high = middle
    }
    return low
}

const braid = (u: StyleUniforms): Style => ({
    steps: 7,
    matter: (place) => {
        const field = createField(u, place.turn)
        const beat = u.phase.mul(u.braidBeats).toVar()
        const travel = (waves: number): NF => float(waves).mul(place.turn).sub(floor(u.turns.mul(waves).add(0.5)).mul(u.phase))
        const disturbed = pow(max(cos(travel(DISTURBED).sub(beat).mul(TAU)).mul(0.5).add(0.5), 0.0), 4.0).toVar()
        const kinks = travel(KINKS).toVar()
        const top = float(-9.0).toVar()
        const solid = float(0.0).toVar()
        const edge = float(1.0).toVar()
        const thick = min(u.scale.mul(0.5).div(u.width), 0.2).toVar()
        const climb = u.half.div(u.width).toVar()
        const minWide = u.texel.mul(MIN_STRAND_PIXELS).div(u.width).toVar()
        for (let i = 0; i < STRANDS; i += 1) {
            const [wind, start, churn] = [u.winds[i]!, u.starts[i]!, u.churns[i]!]
            If(start.z.greaterThan(0.5), () => {
                const slip = sin(float(CROSS_WAVES[i]!).mul(place.turn).sub(beat).add(churn.x).mul(TAU)).mul(0.09)
                const winding = wind.x.mul(place.turn).sub(wind.y.mul(u.phase)).add(start.x).add(slip).mul(TAU).toVar()
                const wander = wind.z.mul(place.turn).sub(wind.w.mul(u.phase)).add(start.y).mul(TAU).toVar()
                const breath = sin(float(BREATH_WAVES[i]!).mul(place.turn).add(beat).add(churn.z).mul(TAU)).mul(BREATH).add(1.0)
                const wobble = sin(beat.mul(2.0).add(churn.y).mul(TAU)).mul(0.15)
                const kink = sin(kinks.add(churn.y).add(wobble).mul(TAU)).mul(disturbed).mul(KINK)
                const way = sin(winding).mul(breath).mul(SWAY).add(sin(wander).mul(WANDER)).add(kink).mul(u.fit).add(0.5)
                const rise = cos(winding).toVar()
                const girth = thick.mul(sin(wander.add(winding)).mul(SWELL).add(1.0))
                const wide = max(girth, minWide).toVar()
                const above = place.height.mul(climb).sub(rise.mul(u.fit).mul(max(climb.sub(wide), 0.0)))
                const off = length(vec2(place.across.sub(way), above)).div(wide).toVar()
                If(off.lessThan(1.0).and(rise.greaterThan(top)), () => {
                    top.assign(rise)
                    edge.assign(off.mul(off))
                })
            })
        }
        const grain = vec2(0.0).toVar()
        If(top.greaterThan(-2.0), () => {
            grain.assign(field.smooth(place.radius, max(u.scale.mul(0.35), u.texel), 7.0, 600).sub(0.5))
            const body = mix(0.3, 2.4, u.density).mul(sqrt(float(1.0).sub(edge))).add(grain.x.mul(mix(1.4, 0.2, u.density)))
            solid.assign(clamp(body, 0.0, 1.0))
        })
        const bell = sqrt(max(float(1.0).sub(pow(abs(place.across.mul(2.0).sub(1.0)), 2.0)), 0.0))
        const haze = bell.mul(pow(u.density, 1.5)).mul(0.26).toVar()
        const hazy = haze.greaterThan(solid)
        return {
            solid: max(solid, haze),
            dark: () => select(hazy, float(0.85), edge.mul(0.45).add(0.36).sub(top.mul(0.3)).add(grain.y.mul(0.6))),
            packed: select(hazy, 1.0, max(climb.div(thick).mul(2.0), 1.0)),
        }
    },
})

// cot(23°) / 2π to cot(18°) / 2π; wake spacing caps against width so high Wake Size stretches into bold diagonal streaks.
const WAKE_SLANT_BASE = 0.375
const WAKE_SLANT_WIDE = 0.49
const WAKE_ACROSS_BASE = 2.56
// WIDEST_WAKE in spec.ts mirrors this.
const WAKE_ACROSS_WIDE = 3.24
const WAKE_ALONG_BASE = 2.15
const WAKE_ALONG_WIDE = 3.4

const ice = (u: StyleUniforms): Style => ({
    steps: 4,
    sheeted: true,
    matter: (place) => {
        const poleZ = abs(u.pole.z).toVar()
        const field = createField(u, place.turn)

        const zoneAt = place.across.mul(3.4).toVar()
        const zoneIndex = floor(zoneAt).toVar()
        const zone = mix(
            field.ringlet(zoneIndex, 410),
            field.ringlet(zoneIndex.add(1.0), 410),
            smoothstep(0.22, 0.78, fract(zoneAt)),
        ).toVar()
        const gapA = field.ringlet(float(0.0), 415).toVar()
        const gapB = field.ringlet(float(1.0), 415).toVar()
        const hasGap = step(0.45, gapA.x)
        const gapCenter = mix(0.24, 0.78, gapA.y)
        const gapHalf = mix(0.035, 0.075, gapB.x).toVar()
        const gapVisible = wideEnough(gapHalf.mul(u.width).mul(2.0), place.blur)
        const gapCut = smoothstep(gapHalf.mul(0.55), gapHalf.mul(1.25), abs(place.across.sub(gapCenter)))
        const gapFactor = mix(1.0, gapCut, hasGap.mul(gapVisible)).toVar()

        const dir = select(u.turns.greaterThan(0.0), float(1.0), float(-1.0))
        const midRadius = u.inner.add(u.width.mul(0.5)).toVar()
        const rawSpacing = u.scale.mul(0.95).toVar()
        const maxSpacing = u.width.mul(0.11).toVar()
        const wakeSpacing = min(rawSpacing, maxSpacing).toVar()
        const stretch = clamp(rawSpacing.div(max(maxSpacing, 1e-4)).sub(1.0).div(3.0), 0.0, 1.0).toVar()
        const slant = dir.mul(mix(WAKE_SLANT_BASE, WAKE_SLANT_WIDE, stretch)).toVar()
        const acrossCell = wakeSpacing.mul(mix(WAKE_ACROSS_BASE, WAKE_ACROSS_WIDE, stretch)).toVar()
        const alongCell = wakeSpacing.mul(mix(WAKE_ALONG_BASE, WAKE_ALONG_WIDE, stretch)).toVar()
        const localSpacing = wakeSpacing.mul(place.radius.div(midRadius)).toVar()
        const wakeSeen = wideEnough(localSpacing, place.blur).toVar()
        const wakeSignal = float(0.0).toVar()
        // Wakes run coherently through the ring's full thickness so thick sheets stay aligned.
        If(wakeSeen.greaterThan(0.01), () => {
            const primary = field.spiral(place.radius, slant, acrossCell, alongCell, midRadius, 420, null).x.sub(0.5).toVar()
            const sub = float(0.0).toVar()
            if (!place.shadow) {
                const subSeen = wideEnough(localSpacing.mul(0.5), place.blur).mul(float(1.0).sub(u.round.mul(0.5))).toVar()
                If(subSeen.greaterThan(0.01), () => {
                    sub.assign(field.spiral(place.radius, slant, acrossCell.mul(0.5), alongCell.mul(0.5), midRadius, 430, null).x.sub(0.5).mul(subSeen).mul(0.45))
                })
            }
            wakeSignal.assign(primary.mul(0.85).add(sub).mul(wakeSeen))
        })
        const wake = smoothstep(0.24, 0.76, wakeSignal.mul(1.9).add(0.5)).toVar()

        const grainVal = float(0.0).toVar()
        if (!place.shadow) {
            const acrossVec = cross(u.pole, u.along).toVar()
            const lean = u.pole.xy.negate().div(select(u.pole.z.lessThan(0.0), min(u.pole.z, -0.05), max(u.pole.z, 0.05))).toVar()
            const tang = acrossVec.mul(place.plane.x).sub(u.along.mul(place.plane.y)).div(max(place.radius, 1e-6)).toVar()
            const azimBlur = max(length(vec2(tang.x.add(tang.z.mul(lean.x)), tang.y.add(tang.z.mul(lean.y)))), 0.6).mul(u.texel).toVar()
            const grainOpen = max(poleZ, 0.25).toVar()
            const grainBase = u.artTexel.mul(2.6).toVar()
            // Keep height shift under one grain cell and omit lift so thick sheets vary without forming a dither lattice.
            const layerShift = place.height.mul(0.5).add(0.5).mul(u.round).toVar()
            const grainRadius = place.radius.add(layerShift.mul(grainBase).mul(0.75)).toVar()
            const grainRA = grainBase.div(grainOpen).toVar()
            const grainVisA = wideEnough(grainRA, place.blur).mul(wideEnough(grainBase, azimBlur)).toVar()
            const grainA = float(0.5).toVar()
            If(grainVisA.greaterThan(0.01), () => {
                grainA.assign(mix(float(0.5), field.smooth(grainRadius, grainRA, grainOpen, 440, null).x, grainVisA))
            })
            const grainWB = grainBase.div(grainOpen).toVar()
            const grainVisB = wideEnough(grainBase, place.blur).mul(wideEnough(grainWB, azimBlur))
                .mul(float(1.0).sub(smoothstep(0.55, 0.85, grainOpen))).toVar()
            const grainB = float(0.5).toVar()
            If(grainVisB.greaterThan(0.01), () => {
                grainB.assign(mix(float(0.5), field.smooth(grainRadius, grainBase, float(1.0).div(grainOpen), 450, null).x, grainVisB))
            })
            const microCell = u.artTexel.mul(1.8).toVar()
            const microRadius = place.radius.add(layerShift.mul(microCell).mul(0.75)).toVar()
            const microVis = wideEnough(microCell, max(place.blur, azimBlur)).toVar()
            const micro = float(0.0).toVar()
            If(microVis.greaterThan(0.01), () => {
                micro.assign(centered(field.smooth(microRadius, microCell, 1.0, 460, null).x).mul(microVis).mul(0.5))
            })
            const grainW = max(grainVisA.add(grainVisB), 1.0)
            grainVal.assign(centered(grainA).mul(grainVisA).add(centered(grainB).mul(grainVisB)).div(grainW).add(micro))
        }

        const edge = smoothstep(0.0, 0.06, place.across).mul(float(1.0).sub(smoothstep(0.90, 1.0, place.across))).toVar()
        const zoneFill = mix(0.52, 1.12, zone.x).mul(gapFactor).mul(edge).toVar()
        // Near edge-on a thick ring packs along the sightline, so grains shift from punching holes to modulating frost tone.
        const edgeBand = float(1.0).sub(smoothstep(0.05, 0.22, poleZ)).mul(u.round).toVar()
        const wakeFill = mix(0.58, 1.25, wake)
        const grainPunch = grainVal.mul(mix(0.26, 0.08, edgeBand))
        const baseDensity = mix(0.0, 1.35, pow(u.density, 0.65)).toVar()
        const rawSolid = baseDensity.mul(zoneFill).mul(wakeFill.add(grainPunch)).toVar()
        const edgeFloor = baseDensity.mul(max(zoneFill, edge.mul(0.85))).mul(1.45)
        const solid = clamp(mix(rawSolid, max(rawSolid, edgeFloor), edgeBand), 0.0, 0.97)
        const dark = (): NF => clamp(
            float(0.54).sub(centered(wake).mul(0.76)).sub(grainVal.mul(0.16)).add(centered(zone.y).mul(0.24)),
            0.08, 0.96,
        )
        return { solid, dark, packed: mix(1.0, 1.35, u.round).mul(mix(1.0, 1.35, edgeBand)) }
    },
    // Swatch 0 is reserved for 1-px glints so bright frost peaks never form white blobs or crosses.
    pick: (dark, light) => max(paletteIndex(light.add(dark.sub(0.5).mul(0.75))), 1.0),
    glint: ({ at, across, cell, frag, tiled, dark, lean, rank, scene }) => {
        const flash = float(0.0).toVar()
        If(u.detail.greaterThan(0.001), () => {
            const plane = vec2(dot(at, u.along), dot(at, across)).toVar()
            const radius = length(plane).toVar()
            const turn = fract(select(radius.greaterThan(1e-6), atan(plane.y, plane.x), 0.0).div(TAU).add(1.0)).toVar()
            const lift = dot(at, u.pole).toVar()
            const glintOpen = max(abs(u.pole.z), 0.18).toVar()
            const roomSize = max(u.artTexel.mul(3.6).div(sqrt(glintOpen)), u.artTexel.mul(1.8).div(glintOpen)).toVar()
            const roomIndex = floor(radius.sub(u.inner).div(roomSize)).toVar()
            const liftCell = u.artTexel.mul(3.6).toVar()
            const multiLift = u.round.greaterThan(0.0).and(u.half.greaterThan(u.artTexel.mul(2.0))).toVar()
            const liftRoom = select(multiLift, floor(lift.div(liftCell)), 0.0).toVar()
            const field = createField(u, turn)
            const ring = field.row(roomIndex.add(liftRoom.mul(4096.0)), roomSize, 1.0, 470, radius)
            const room = floor(ring.along).toVar()
            const spot = field.cellOf(ring, room, 471).toVar()
            const glintRadius = u.inner.add(roomIndex.add(0.5).add(centered(bounce(spot.x)).mul(0.4)).mul(roomSize)).toVar()
            const glintAngle = turn.add(room.add(0.5).add(centered(bounce(spot.y)).mul(0.4)).sub(ring.along).div(ring.count)).mul(TAU).toVar()
            const glintLift = select(
                multiLift,
                clamp(liftRoom.add(0.5).add(centered(bounce(spot.x.add(spot.y))).mul(0.4)).mul(liftCell), u.half.negate(), u.half),
                0.0,
            ).toVar()
            const glintPos = u.along.mul(cos(glintAngle).mul(glintRadius))
                .add(across.mul(sin(glintAngle).mul(glintRadius)))
                .add(u.pole.mul(glintLift)).toVar()
            const tile = tiled.greaterThan(0.5)
            const fraction = fract(scene.origin).toVar()
            const origin = select(tile, fraction, scene.origin).toVar()
            const glintCell = floor(vec2(glintPos.x.add(0.5), float(0.5).sub(glintPos.y)).mul(scene.pixels).add(origin).add(0.5)).toVar()
            const miss = abs(glintCell.sub(select(tile, cell.add(fraction), frag))).toVar()
            const onPixel = miss.x.lessThan(0.5).and(miss.y.lessThan(0.5))
            If(onPixel, () => {
                const look = field.cellOf(ring, room, 472).toVar()
                const phi = look.x.mul(TAU)
                const leanAmt = mix(0.25, 0.92, bounce(look.y)).toVar()
                const viewPole = u.pole.mul(select(u.pole.z.lessThan(0.0), -1.0, 1.0)).toVar()
                const tangent = u.along.mul(cos(phi)).add(across.mul(sin(phi)))
                const facetN = normalize(viewPole.mul(sqrt(max(float(1.0).sub(leanAmt.mul(leanAmt)), 0.0))).add(tangent.mul(leanAmt))).toVar()
                const out = at.div(max(length(at), 1e-6)).toVar()
                const texel = float(1.0).div(scene.pixels).toVar()
                const cut = shadowCut(rank, scene.pixels).toVar()
                const baseCone = mix(0.02, 0.42, pow(u.detail, 1.15))
                    .mul(clamp(float(1.15).sub(dark.mul(0.7)), 0.45, 1.15))
                    .mul(wideEnough(roomSize, u.texel)).toVar()
                const toEye = vec3(0.0, 0.0, 1.0)
                scene.lights.forEach((light, i) => {
                    const power = scene.rig.slots[i]!.place.z.toVar()
                    If(power.greaterThan(0.0).and(flash.lessThan(0.5)), () => {
                        const toward = light.sub(at).toVar()
                        const reach = max(length(toward), 1e-4).toVar()
                        const toLight = toward.div(reach).toVar()
                        const clear = peerCoverage(scene, cell, at, toLight, reach, i).lessThan(0.5)
                        If(clear.and(umbraDepth(at, toLight, reach, scene.radius, lean, texel).lessThan(cut)), () => {
                            const handle = scene.handles[i]!.sub(at).toVar()
                            const toHandle = handle.div(max(length(handle), 1e-4)).toVar()
                            const above = dot(toHandle, viewPole).toVar()
                            // Forward scatter: backlit ice glitters more frequently as a light swings behind the ring plane.
                            const backlit = float(1.0).sub(smoothstep(-0.35, 0.25, above)).toVar()
                            const litSide = mix(0.22, 1.0, smoothstep(-0.35, 0.75, dot(out, toLight))).toVar()
                            const frontLight = toLight.sub(viewPole.mul(min(dot(toLight, viewPole), 0.0).mul(2.0))).toVar()
                            const halfSum = frontLight.add(toEye).toVar()
                            const halfLen = length(halfSum).toVar()
                            const halfVec = select(halfLen.greaterThan(1e-4), halfSum.div(halfLen), viewPole).toVar()
                            const align = dot(facetN, halfVec)
                            const cone = min(baseCone.mul(mix(1.0, 2.4, backlit)).mul(litSide).mul(clamp(power, 0.0, 1.8)), 0.78)
                            If(float(1.0).sub(align).lessThan(cone), () => { flash.assign(1.0) })
                        })
                    })
                })
            })
        })
        return flash
    },
})

export const SHADER_STYLES: Record<SheetStyle, (u: StyleUniforms) => Style> = { classic, bands, dust, braid, ice }
