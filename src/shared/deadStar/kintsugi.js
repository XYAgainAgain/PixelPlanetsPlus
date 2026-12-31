import { abs, dot, float, length, max, min, select, smoothstep } from 'three/tsl'
import { ease } from '../star/prominences/curve.js'
import { cellVector, dot as dotOf, plus, saltAt, scaled, shifted, unit } from './numbers.js'
import { SHATTER_ROWS, fillShatter, readShatter } from './shatter.js'

const fill = (rows, star) => {
    const { seed, viewer } = star
    const start = unit(shifted(cellVector(2, 3, 1, saltAt(seed, 214)), -0.4997))
    // The leaf: the shard's heat, then the Crystal value where it freezes
    fillShatter(rows, star, { depth: [0.66, 0.57, 2.35], minPixels: 8, leaf: (middle, facet) => {
        const facing = dotOf(unit(plus(scaled(shifted(facet, -0.5), 0.84), middle)), viewer)
        return [Math.max(0, facet[1] * 0.59 + facing * 0.14 - 0.025) + ease(0.952, 0.991, facing) * 0.84, (1 - Math.abs(dotOf(middle, start))) * 0.91 + facet[0] * 0.088 + 0.001]
    } })
}

const look = (at, _seed, k, samples, _time, viewer, rows, soft = false) => {
    const pixel = float(2).div(samples).toVar()
    const sight = max(dot(at, viewer), 0.32).toVar()
    const line = float(0).toVar()
    const spill = float(0).toVar()
    const shard = readShatter(at, rows, (offset, span, axis, phase, level) => {
        const major = level.lessThan(3)
        // A pixel projected onto the cut, so the banks stay joined toward the limb
        const slope = axis.sub(at.mul(dot(axis, viewer).div(sight)))
        const footprint = pixel.mul(length(slope).clamp(1, 2.4)).toVar()
        const half = span.mul(phase.mul(0.004).add(0.016)).add(0.002).toVar()
        const width = select(major, max(half, footprint.mul(1.08)), max(half.mul(0.55), footprint.mul(0.57)))
        const share = abs(offset).div(width).toVar()
        const visible = major.or(half.greaterThanEqual(pixel.mul(0.37)))
        const core = select(major.and(share.lessThan(0.5)), 1.0, 0.5)
        line.assign(max(line, soft
            ? select(visible, smoothstep(0.7, 1.25, share).oneMinus().add(select(major, smoothstep(0.25, 0.65, share).oneMinus(), 0.0)).mul(0.5), 0.0)
            : select(visible.and(share.lessThanEqual(1)), core, 0.0)))
        spill.assign(max(spill, select(major, smoothstep(1, 2.8, share).oneMinus(), 0.0)))
        return offset
    })
    return {
        heat: min(shard.x.add(spill.mul(0.21)), 1),
        line,
        solid: select(k.grown.greaterThanEqual(shard.y), 1.0, 0.0),
    }
}

export const kintsugi = /*@__PURE__*/ Object.assign(look, { rows: SHATTER_ROWS, fill })
