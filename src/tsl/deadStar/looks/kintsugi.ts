import { abs, dot, float, length, max, min, select, smoothstep } from 'three/tsl'
import { ease } from '../../star/prominences/growth'
import { cellVector, saltAt } from '../tables'
import type { Crystal } from './contract'
import { createShatter } from './shatter'

export const kintsugi: Crystal = (u, k, table) => {
    // x: the shard's heat, y: the Crystal value where it freezes
    const shatter = createShatter(u, k, table, { depth: [0.66, 0.57, 2.35], minPixels: 8, leaf: (middle, facet) => {
        const facing = facet.clone().subScalar(0.5).multiplyScalar(0.84).add(middle).normalize().dot(u.viewer.value)
        const start = cellVector(2, 3, 1, saltAt(u, 214)).subScalar(0.4997).normalize()
        return [Math.max(0, facet.y * 0.59 + facing * 0.14 - 0.025) + ease(0.952, 0.991, facing) * 0.84, (1 - Math.abs(middle.dot(start))) * 0.91 + facet.x * 0.088 + 0.001]
    } })
    return (at) => {
        const pixel = float(2).div(u.pixels).toVar()
        const sight = max(dot(at, u.viewer), 0.32).toVar()
        const line = float(0).toVar()
        const spill = float(0).toVar()
        const shard = shatter(at, (offset, span, axis, phase, level) => {
            const major = level.lessThan(3)
            // A pixel projected onto the cut, so the banks stay joined toward the limb
            const slope = axis.sub(at.mul(dot(axis, u.viewer).div(sight)))
            const footprint = pixel.mul(length(slope).clamp(1, 2.4)).toVar()
            const half = span.mul(phase.mul(0.004).add(0.016)).add(0.002).toVar()
            const width = select(major, max(half, footprint.mul(1.08)), max(half.mul(0.55), footprint.mul(0.57)))
            const share = abs(offset).div(width).toVar()
            const visible = major.or(half.greaterThanEqual(pixel.mul(0.37)))
            const core = select(major.and(share.lessThan(0.5)), 1.0, 0.5)
            line.assign(max(line, select(visible.and(share.lessThanEqual(1)), core, 0.0)))
            spill.assign(max(spill, select(major, smoothstep(1, 2.8, share).oneMinus(), 0.0)))
            return offset
        })
        return {
            heat: min(shard.x.add(spill.mul(0.21)), 1),
            line,
            solid: select(k.grown.greaterThanEqual(shard.y), 1.0, 0.0),
        }
    }
}
