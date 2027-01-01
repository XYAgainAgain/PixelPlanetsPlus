import { Vector3 } from 'three/webgpu'
import { abs, atan, cos, dot, float, length, max, min, normalize, select, sin, sqrt, texture, uniform, vec2, vec3 } from 'three/tsl'
import { lensColumn, readLens } from '../../shared/blackHole/lens.js'
import { SHADOW } from '../../shared/blackHole/table.js'
import type { NB, NF, NV2, NV3 } from '../common'
import type { RingLens, StarHost } from '../ring/common'
import type { HostBody } from '../ring/spec'
import { lens } from './body'
import { hasLateImage, imageOf } from './image'
import { HOLE_WIDTH, archOf, holeBody, holeReach, type HoleKnobs } from './choice'

// Mirrors where the gas ends, in shared/blackHole/blackHole.js
const LAST_ANGLE = 1.45 * Math.PI
// Edge-on, a path meets the plane too far out for a float, so its straight piece starts at this angle or sooner
const NEAR_ANGLE = 0.3
// The sine of a quarter degree: edge-on, the whole arch shows one point of the ring, and a pixel needs some width
const NARROWEST = 0.0044

/* A path meets a ring's plane twice at most. Mirrors the disk's angles in shared/blackHole/blackHole.js, so a ring goes on where the gas ends. */
const trace = (scale: NF) => (spot: NV2, pole: NV3, half: NF) => {
    const b = max(length(spot).mul(scale), 0.0001).toVar()
    const out = spot.mul(scale).div(b).toVar()
    const slope = dot(out, pole.xy).toVar()
    const nearHalf = slope.mul(pole.z).lessThan(0.0).toVar()
    const lead = atan(abs(pole.z), abs(slope).add(0.00001)).toVar()
    const read = readLens(texture(lens()), lensColumn(max(b, 0.15)), select(nearHalf, lead, float(Math.PI).sub(lead))).toVar()
    // A path that falls in can meet the plane first
    const far = select(nearHalf, read.y, read.x).greaterThan(0.001).and(select(nearHalf, b.greaterThan(SHADOW).and(lead.lessThan(LAST_ANGLE - Math.PI)), read.x.lessThan(b.mul(1.2)))).toVar()
    // Past the plane, the near side counts only where the ring is thick enough to reach it, and from high above the other leg covers it. 0.7 is for the bend.
    const near = nearHalf.or(abs(slope).mul(b).mul(0.7).lessThan(half.mul(scale)).and(far.not().or(lead.lessThan(1.0)))).toVar()
    return { meets: (first: NB): NB => select(first, near, far), leg: (first: NB) => {
        const exact = nearHalf.and(lead.greaterThan(0.01)).toVar()
        const angle0 = select(exact, lead, max(lead, min(b.div(3.0), 1.0).mul(NEAR_ANGLE)))
        const angle = select(first, angle0, select(nearHalf, lead.add(Math.PI), float(Math.PI).sub(lead))).toVar()
        const early = float(1.0).sub(cos(angle))
        // The row read is for the other side, and this early the path has hardly bent
        const v = select(first, select(exact, read.x, sin(angle).add(early.mul(early).div(max(b, 1.0).mul(2.0)))), select(nearHalf, read.y, read.x)).toVar()
        const height = max(v, 0.0001).toVar()
        // (dv/dφ)² = 1 − v² + v³ ÷ b, and v falls after the closest point
        const change = sqrt(max(height.mul(height).oneMinus().add(height.mul(height).mul(height).div(b)), 0.0)).mul(select(angle.lessThan(read.w.add(Math.PI).mul(0.5)), 1.0, -1.0)).toVar()
        const from = vec3(out.mul(sin(angle)), cos(angle)).toVar()
        const ahead = vec3(out.mul(cos(angle)), sin(angle).negate()).toVar()
        const way = normalize(ahead.mul(height).sub(from.mul(change))).toVar()
        const at = from.mul(b.div(height).div(scale)).toVar()
        const closest = dot(at, way).negate().toVar()
        const parted = max(closest.negate(), 0.0).mul(scale).mul(2.0).div(b.mul(b)).add(1.0)
        // From here, both rims are in reach of a ring seen along its plane
        const nearest = at.add(way.mul(closest)).toVar()
        const split = float(0.001).sub(nearest.z).div(min(way.z, -0.0001))
        return {
            from: nearest, way, beyond: max(angle.div(Math.PI).sub(1.0), 0.0),
            // The leg that crosses on this side goes all the way, or the rim there has a seam. The other covers the near side, or what follows the closest point.
            start: select(first.or(near.not()), float(-1000.0), select(nearHalf, 0.0, split)), stop: select(first.and(nearHalf.not()), split, float(1000.0)),
            spread: [from.mul(height).add(ahead.mul(change)).normalize().mul(min(parted, 12.0)), vec3(out.y.negate(), out.x, 0.0).mul(max(abs(sin(angle)), NARROWEST).div(height))] as const,
        }
    } }
}

export interface HoleRings { readonly host: StarHost, aim: (hole: HoleKnobs, pose: { readonly tilt: number, readonly tip: number }, spin: number) => void }
export const createHoleRings = (hole: () => HoleKnobs, color: () => string, depth: StarHost['depth']): HoleRings => {
    const [scale, bright] = [uniform(HOLE_WIDTH), uniform(new Vector3())]
    const bent: RingLens = { bends: () => hole().bend, arch: (outer, lean) => archOf(hole(), outer, lean), scale, bright, trace: trace(scale), image: imageOf(scale), late: hasLateImage, reach: () => holeReach(hole()) }
    return {
        host: {
            body: (): HostBody => holeBody(hole()), clocks: (at) => [at, -at], color, depth, lens: bent,
            // The hole's depth hides what is behind it
            face: () => vec2(0.0),
        },
        aim: (worn, { tilt, tip }, spin) => {
            scale.value = HOLE_WIDTH / worn.size
            const [turn, share] = [tilt * Math.PI / 180, worn.look ? 0.16 * worn.beaming * Math.cos(tip * Math.PI / 180) : 0]
            bright.value.set(Math.cos(turn), Math.sin(turn), 0).multiplyScalar(-spin * share)
        },
    }
}
