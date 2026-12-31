import { clamp, cos, dot, exp, float, max, sqrt } from 'three/tsl'
import { fraction } from '../star/numbers.js'
import { salted, swing } from '../star/parts.js'
import { cellVector, plus, saltAt, scaled, shifted, unit } from './numbers.js'
import { beat } from './parts.js'

/* A tetrahedron's corners, so every side of the star has a source */
const SOURCES = [[0.58, 0.58, 0.58], [-0.58, -0.58, 0.58], [-0.58, 0.58, -0.58], [0.58, -0.58, -0.58]]

/* Mirrors drift in ../star/parts.js */
const driftAt = (time, laps, reach, start) => {
    const angle = fraction(time * laps) * 2 * Math.PI + start
    return scaled([Math.sin(angle), Math.cos(angle), Math.sin(angle + 2.1)], reach)
}
const fill = (rows, { seed, time }) => {
    const [x, y, z] = scaled(shifted(cellVector(1, 2, 3, saltAt(seed, 215)), -0.5), 1.1)
    const nudges = [[x, y, z], [y, z, x], [z, x, y], [z, y, x]]
    SOURCES.forEach((source, i) => { rows[i].set(...unit(plus(plus(source, nudges[i]), driftAt(time, i % 2 ? 1 : -1, 0.22, i * 1.9))), 0) })
}

const look = (at, seed, k, _samples, time, rows) => {
    const bent = swing(at.mul(2.2), salted(seed, 216)).mul(0.55).toVar()
    const fine = clamp(float(k.octaves).sub(2.0).mul(0.2), 0.0, 1.0).mul(0.3).toVar()
    const heat = float(0.0).toVar()
    SOURCES.forEach((_, i) => {
        const far = sqrt(max(float(2.0).sub(dot(at, rows.element(i).xyz).mul(2.0)), 0.0).add(0.004)).toVar()
        const way = far.mul(k.cells).mul(4.4).add(bent).sub(beat(time, 2, i * 2.3)).toVar()
        const wave = cos(way.sub(cos(way).mul(0.85))).mul(0.5).add(0.5).toVar()
        heat.addAssign(wave.mul(wave).mul(wave).add(cos(way.mul(3.0)).add(1.0).mul(wave.oneMinus()).mul(fine)).mul(exp(far.mul(far).mul(-1.3))))
    })
    return { heat: heat.mul(0.95).add(0.24) }
}

export const pond = /*@__PURE__*/ Object.assign(look, { rows: SOURCES.length, fill })
