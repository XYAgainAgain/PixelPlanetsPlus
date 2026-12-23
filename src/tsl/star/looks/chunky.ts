import { abs, clamp, dot, float, fract, smoothstep, vec3 } from 'three/tsl'
import type { NF, NV3 } from '../../common'
import { askew, hashCell, salted } from '../noise'
import type { StarShared, SurfaceKnobs } from '../uniforms'
import { cellNoise, grain, wrappedDrift } from './parts'

/* Sine of a count of turns, within 0.1%; built-in sines differ between GPUs, which moves dithered pixels */
const roll = (turns: NF): NF => {
    const saw = fract(turns).mul(2.0).sub(1.0).toVar()
    const arch = saw.mul(abs(saw).sub(1.0)).mul(4.0).toVar()
    return arch.mul(abs(arch).mul(0.225).add(0.775))
}

// An icosahedron's six axes
const AXES = [[0.5257, 0.8507, 0], [-0.5257, 0.8507, 0], [0, 0.5257, 0.8507], [0, -0.5257, 0.8507], [0.8507, 0, 0.5257], [0.8507, 0, -0.5257]] as const

export const chunky = (at: NV3, u: StarShared, k: SurfaceKnobs): NF => {
    const broad = cellNoise(at.mul(1.3).add(wrappedDrift(u, -1, 0.22, 1.0)), salted(u, 40)).toVar()
    // Keeps a cell about 5 art pixels wide on the smallest stars
    const cells = k.cells.mul(0.64).add(0.55).min(u.pixels.mul(0.09)).toVar()
    const from = askew(at.add(broad.mul(0.12)).mul(cells)).toVar()
    const push = cellNoise(from.mul(1.3).add(wrappedDrift(u, 1, 0.3)), salted(u, 41)).toVar()
    const place = from.add(push.mul(0.2)).toVar()
    const edge = grain(u, askew(from).mul(2.4), cells.mul(2.4), float(k.octaves).sub(1.0), 43, 0.35).toVar()
    const start = hashCell(vec3(1.0, 2.0, 3.0), salted(u, 42)).xyz.toVar()
    const lap = fract(u.phase.mul(u.churns)).toVar()
    const waves = AXES.map(([x, y, z], i) => roll(dot(place, vec3(x, y, z)).mul(0.5)
        .add([start.x, start.y, start.z][i % 3]!.mul(i < 3 ? 1 : 2)).add(roll(lap.mul(i % 2 ? 1 : -1).add(i * 0.3)).mul(0.16))))
    const puff = abs(waves.reduce<NF>((sum, one) => sum.add(one), float(0.0)).mul(0.42).add(edge.mul(0.2))).toVar()
    const body = smoothstep(0.0, broad.y.mul(0.3).add(0.62), puff).toVar()
    const core = smoothstep(0.35, 1.7, puff)
    const lane = float(1.0).sub(smoothstep(0.1, 0.6, body))
    const heat = float(0.31).add(body.mul(0.2)).add(core.mul(0.33)).add(broad.x.mul(k.patches).mul(0.42)).add(push.z.mul(0.18)).add(edge.mul(0.14))
    return clamp(heat.add(lane.mul(k.threads).mul(0.34)), 0.0, 1.0)
}
