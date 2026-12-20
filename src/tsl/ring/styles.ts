import { If, abs, clamp, float, floor, fract, length, mix, pow, select, smoothstep, step, vec2 } from 'three/tsl'
import type { NF, NV2, UF } from '../common'
import type { RingLook } from './common'
import { createField, type Field, type FieldUniforms } from './noise'
import { RIM_PADS, type StyleId } from './spec'

export interface StyleUniforms extends FieldUniforms {
    width: UF
    density: UF
    scale: UF
    detail: UF
    // How far it is from flat to a torus, 0–1
    round: UF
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
    // Widths of the body past each rim, from RIM_PADS
    pad?: number
}

// Fades a pattern out as its cells shrink below the art pixels, where it would only shimmer.
const visible = (cell: NF, blur: NF): NF => clamp(cell.div(blur).sub(0.6).mul(1.2), 0.0, 1.0)
// Fades a ringlet or streak under 1.5 art pixels wide, whose edges would crawl as the ring turns.
const wideEnough = (width: NF, blur: NF): NF => clamp(width.div(blur).sub(1.0).mul(2.0), 0.0, 1.0)
const centered = (value: NF): NF => value.sub(0.5)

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
        const profile = select(u.round.greaterThan(0.0), float(1.0).sub(smoothstep(0.1, 1.0, radial)), flatProfile).toVar()
        const ring = profile.mul(noise.mul(0.94)).add(centered(u.density).mul(0.75).mul(profile)).toVar()
        const rim = smoothstep(0.62, 0.8, frayed)
        return {
            solid: mix(step(0.28, ring), smoothstep(0.2, 0.4, ring), rim),
            dark: () => ring,
            packed: select(u.round.greaterThan(0.0), float(1.6), float(1.0)),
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
        const fade = select(u.round.greaterThan(0.0), float(1.0).sub(smoothstep(0.0, 1.0, radial)), flatFade).toVar()
        const solid = fade.mul(clamp(wisps.add(u.density.mul(1.5).sub(0.1)), 0.0, 1.2)).mul(mix(0.6, 1.0, u.density))
        return {
            solid,
            dark: () => float(0.5).sub(wisps.mul(0.3)).sub(fade.mul(0.22)).add(centered(noise.y).mul(0.4)),
            packed: select(u.round.greaterThan(0.0), float(1.6), float(1.0)),
        }
    },
})

export const SHADER_STYLES: Record<StyleId, (u: StyleUniforms) => Style> = { classic, bands, dust }
