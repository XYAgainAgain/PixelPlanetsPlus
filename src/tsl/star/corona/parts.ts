import { BufferAttribute, BufferGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import { Fn, If, float, floor, varying, vec2, vec3, vec4 } from 'three/tsl'
import { createBand as createShared, createBandGeometry } from '../../../shared/star/corona/band.js'
import type { CoronaKnobs, CoronaPlace, CoronaStar, CoronaStyle, Painter } from '../../../shared/star/corona/types.js'
import { HOT, type CoronaTone } from '../../../shared/star/corona/tones.js'
import { bandTide, pointBand } from '../../../shared/star/tide.js'
import type { NF, NV4 } from '../../common'
import { paletteAt } from '../../ring/common'
import { artPixel, artRank } from '../shape'
import type { StarShared } from '../uniforms'

export { createCoronaKnobs } from '../../../shared/star/corona/source.js'
export { HOT }
export type { CoronaKnobs, CoronaStyle }

export type Place = CoronaPlace & { readonly rank: NF }
export type Style<Out> = (...args: Parameters<CoronaStyle>) => Painter<Out, Place>

const starOf = (u: StarShared): CoronaStar => ({
    seed: u.salt, time: { get value() { return u.phase.value * u.churns.value } }, samples: u.pixels, outline: u.outline, squash: u.squash,
    tilt: u.tilt, tip: u.tip, turn: u.turn, grip: u.grip, tide: u.tide && bandTide(u.tide),
})

/* `from` and `to` are star radii above the edge; a null `from` is just under the disc's edge, and a null `to` is the full reach. `points` glows over a teardrop's point. */
export const createBand = <Out>(u: StarShared, c: CoronaKnobs, style: Style<Out>, front: boolean, from: number | null, to: number | null, ink = (out: Out, _rank: NF): NV4 => out as unknown as NV4, points = false): Mesh => {
    const band = createShared(starOf(u), c, style, { front, from, to })
    const tilt = band.tilt!
    // xy: place on the picture, 0–1. z: the edge's bulge. w: the style's lap.
    const corner = varying(Fn(() => {
        const { level, edge, lap } = band.corner()
        const spot = vec2(level.x.mul(tilt.x).add(level.y.mul(tilt.y)), level.y.mul(tilt.x).sub(level.x.mul(tilt.y)))
        return vec4(spot.mul(u.pixels.div(u.frame).mul(0.5)).add(0.5), edge, lap)
    })())
    const thin = u.tide ? varying(Fn(band.thin)()) : null
    const raw = corner.xy
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
    material.positionNode = vec3(corner.x.sub(0.5), float(0.5).sub(corner.y), 0.0)
    material.fragmentNode = Fn(() => {
        const out = vec4(0.0).toVar()
        const flat = artPixel(u, raw).toVar()
        const level = vec2(flat.x.mul(tilt.x).sub(flat.y.mul(tilt.y)), flat.x.mul(tilt.y).add(flat.y.mul(tilt.x))).toVar()
        band.visit({ level, edge: corner.z, lap: corner.w, ...(thin && { thin }) }, (place, paint) => {
            const rank = artRank(u, raw).toVar()
            out.assign(ink(paint({ ...place, rank }), rank))
            if (thin && points && !front) pointBand({ h: place.h, reach: c.reach, near: thin.y, at: place.drifted!, seed: u.salt }, out, (heat) => flatten(u, heat, rank, HOT, 0.65))
        })
        return out
    })()

    const mesh = new Mesh(createBandGeometry({ BufferAttribute, BufferGeometry }), material)
    mesh.frustumCulled = false
    mesh.onBeforeRender = band.refresh
    return mesh
}

/* Heat 1 is the first of `steps`, and 0 or less is nothing; `hatch` is the share of a step that dithers */
export const flatten = (u: StarShared, heat: NF, rank: NF, steps: readonly number[], hatch = 0.5): NV4 => {
    const step = floor(float(1.0).sub(heat).mul(steps.length).add(rank.mul(hatch))).toVar()
    const out = paletteAt(steps.map((i) => u.colors[i]!), step)
    If(step.greaterThanEqual(steps.length), () => { out.assign(vec4(0.0)) })
    return out
}

export const flattenTone = (u: StarShared) => ({ over, ...under }: CoronaTone, rank: NF): NV4 => {
    const flat = ({ heat, steps, hatch }: CoronaTone): NV4 => flatten(u, heat, rank, steps, hatch)
    if (!over) return flat(under)
    const out = vec4(0.0).toVar()
    If(over.cover!.greaterThan(0.0), () => { out.assign(flat(over)) }).Else(() => { out.assign(flat(under)) })
    return out
}
