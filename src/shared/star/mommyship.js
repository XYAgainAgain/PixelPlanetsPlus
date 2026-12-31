import { abs, clamp, float, length, max, mix, smoothstep } from 'three/tsl'
import { askew, cellNoise, grain, salted, slopedNoise, wrappedDrift } from './parts.js'

const warm = (lift) => float(0.54).add(lift).sub(max(lift.sub(0.05), 0.0).mul(0.45))

export const mommyship = (at, seed, k, samples, time) => {
    const fine = askew(at.mul(k.cells)).toVar()
    const push = cellNoise(fine.mul(0.8).add(wrappedDrift(time, 1, 0.45)), salted(seed, 20)).toVar()
    const curl = cellNoise(askew(fine.mul(1.7).add(push.mul(0.9))).add(wrappedDrift(time, -1, 0.4, 2.0)), salted(seed, 21)).toVar()
    const warped = fine.add(push.mul(0.55)).add(curl.mul(0.22)).toVar()
    const broad = cellNoise(at.mul(1.3).add(wrappedDrift(time, -1, 0.22, 1.0)), salted(seed, 22)).toVar()
    const cloud = grain(askew(warped).mul(1.15), seed, samples, time, k.cells.mul(1.15), float(k.octaves), 23, 0.35).toVar()
    // Shrinks slower than the cells grow, so a few cells still get a whole net
    const net = float(0.52).add(float(0.5).div(k.cells)).toVar()
    const fold = slopedNoise(askew(warped.mul(net).add(5.3)).add(wrappedDrift(time, 1, 0.25, 3.0)), salted(seed, 31)).toVar()
    // Divided by the slope, so a flat stretch near zero can't flood into one dark hole
    const line = abs(fold.w.add(cloud.mul(0.2))).div(length(fold.xyz).mul(0.65).add(0.35)).toVar()
    const width = mix(0.09, 0.32, smoothstep(-0.45, 0.55, broad.y)).max(k.cells.mul(1.4).div(samples)).toVar()
    const vein = float(1.0).sub(smoothstep(width.mul(0.55), width, line)).toVar()
    const lane = float(1.0).sub(smoothstep(width, width.add(0.28), line)).mul(0.1)
    const glint = smoothstep(0.36, 0.56, push.y.mul(0.6).add(cloud).add(broad.z.mul(0.25)))
    const lift = cloud.mul(0.42).add(push.x.mul(0.1)).add(broad.x.mul(k.patches).mul(0.38)).sub(lane).toVar()
    return clamp(warm(lift).add(glint.mul(0.28)).add(vein.mul(k.threads).mul(0.7)), 0.0, 1.0)
}
