import { Vector3 } from 'three/webgpu'
import { clamp, cos, dot, exp, float, max, sqrt } from 'three/tsl'
import type { NF } from '../../common'
import { cellVector, driftAt, saltAt } from '../tables'
import { beat, salted, swing } from './parts'
import type { Ripples } from './contract'

/* A tetrahedron's corners, so every side of the star has a source */
const SOURCES = [[0.58, 0.58, 0.58], [-0.58, -0.58, 0.58], [-0.58, 0.58, -0.58], [0.58, -0.58, -0.58]] as const

export const pond: Ripples = (u, k, table) => {
    const middles = table(SOURCES.length, (rows) => {
        const { x, y, z } = cellVector(1, 2, 3, saltAt(u, 215)).subScalar(0.5).multiplyScalar(1.1)
        const nudges = [[x, y, z], [y, z, x], [z, x, y], [z, y, x]] as const
        SOURCES.forEach((source, i) => { rows[i]!.set(...new Vector3(...source).add(new Vector3(...nudges[i]!)).add(driftAt(u, i % 2 ? 1 : -1, 0.22, i * 1.9)).normalize().toArray(), 0) })
    })
    return (at) => {
        const bent = swing(at.mul(2.2), salted(u, 216)).mul(0.55).toVar()
        const fine = clamp(float(k.octaves).sub(2.0).mul(0.2), 0.0, 1.0).mul(0.3).toVar()
        const heat = float(0.0).toVar()
        SOURCES.forEach((_, i) => {
            const far = sqrt(max(float(2.0).sub(dot(at, middles.element(i).xyz).mul(2.0)), 0.0).add(0.004)).toVar()
            const way = far.mul(k.cells).mul(4.4).add(bent).sub(beat(u, 2, i * 2.3)).toVar()
            const wave = cos(way.sub(cos(way).mul(0.85))).mul(0.5).add(0.5).toVar() as NF
            heat.addAssign(wave.mul(wave).mul(wave).add(cos(way.mul(3.0)).add(1.0).mul(wave.oneMinus()).mul(fine)).mul(exp(far.mul(far).mul(-1.3))))
        })
        return { heat: heat.mul(0.95).add(0.24) }
    }
}
