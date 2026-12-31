import { abs, clamp, dot, float, fract, smoothstep, vec3 } from 'three/tsl'
import { hashCell } from '../noise.js'
import { askew, cellNoise, grain, salted, wrappedDrift } from './parts.js'

/* Sine of a count of turns, within 0.1%; built-in sines differ between GPUs, which moves dithered pixels */
const roll = (turns) => {
    const saw = fract(turns).mul(2.0).sub(1.0).toVar()
    const arch = saw.mul(abs(saw).sub(1.0)).mul(4.0).toVar()
    return arch.mul(abs(arch).mul(0.225).add(0.775))
}

// An icosahedron's six axes
const AXES = [[0.5257, 0.8507, 0], [-0.5257, 0.8507, 0], [0, 0.5257, 0.8507], [0, -0.5257, 0.8507], [0.8507, 0, 0.5257], [0.8507, 0, -0.5257]]

export const chunky = (at, seed, k, samples, time, soft = false) => {
    const broad = cellNoise(at.mul(1.3).add(wrappedDrift(time, -1, 0.22, 1.0)), salted(seed, 40)).toVar()
    const whole = k.cells.mul(0.64).add(0.55)
    // Keeps a cell about 5 art pixels wide on the smallest stars. Without a grid, the pattern would grow and shrink with the zoom.
    const cells = (soft ? whole : whole.min(samples.mul(0.09))).toVar()
    const from = askew(at.add(broad.mul(0.12)).mul(cells)).toVar()
    const push = cellNoise(from.mul(1.3).add(wrappedDrift(time, 1, 0.3)), salted(seed, 41)).toVar()
    const place = from.add(push.mul(0.2)).toVar()
    const edge = grain(askew(from).mul(2.4), seed, samples, time, cells.mul(2.4), float(k.octaves).sub(1.0), 43, 0.35).toVar()
    const start = hashCell(vec3(1.0, 2.0, 3.0), salted(seed, 42)).xyz.toVar()
    const lap = fract(time).toVar()
    const waves = AXES.map(([x, y, z], i) => roll(dot(place, vec3(x, y, z)).mul(0.5)
        .add([start.x, start.y, start.z][i % 3].mul(i < 3 ? 1 : 2)).add(roll(lap.mul(i % 2 ? 1 : -1).add(i * 0.3)).mul(0.16))))
    const puff = abs(waves.reduce((sum, one) => sum.add(one), float(0.0)).mul(0.42).add(edge.mul(0.2))).toVar()
    const body = smoothstep(0.0, broad.y.mul(0.3).add(0.62), puff).toVar()
    const core = smoothstep(0.35, 1.7, puff)
    const lane = float(1.0).sub(smoothstep(0.1, 0.6, body))
    const heat = float(0.31).add(body.mul(0.2)).add(core.mul(0.33)).add(broad.x.mul(k.patches).mul(0.42)).add(push.z.mul(0.18)).add(edge.mul(0.14))
    return clamp(heat.add(lane.mul(k.threads).mul(0.34)), 0.0, 1.0)
}
