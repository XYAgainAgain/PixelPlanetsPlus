import { clamp, dot, float, mix, sin, smoothstep, vec3 } from 'three/tsl'
import { cellNoise, drift, salted } from '../star/parts.js'
import { beat } from './parts.js'

export const silk = (at, seed, k, _samples, time) => {
    const wind = cellNoise(at.mul(k.cells.mul(0.42)).add(drift(time, 1, 0.35)), salted(seed, 220)).toVar()
    const cloth = at.add(wind.mul(0.3)).toVar()
    const curl = sin(dot(cloth, vec3(0.78, -0.35, 0.52)).mul(k.cells).mul(1.2).add(beat(time, 1, 2.0))).toVar()
    const fold = dot(cloth, vec3(-0.25, 0.9, 0.36)).mul(k.cells).mul(2.3).add(curl.mul(1.9)).add(beat(time, 1)).toVar()
    const wave = sin(fold.add(sin(fold).mul(0.8))).toVar()
    const full = mix(float(0.4), 1.0, smoothstep(-0.4, 0.2, wind.z)).toVar()
    const sheen = smoothstep(0.55, 0.97, wave)
    const fine = sin(fold.mul(3.0).add(wind.x.mul(4.0))).mul(clamp(float(k.octaves).sub(3.0), 0.0, 2.0)).mul(0.08)
    const weave = sin(dot(cloth, vec3(0.86, 0.22, -0.46)).mul(k.cells).mul(2.1).sub(beat(time, 1))).mul(full.oneMinus()).mul(0.2)
    return {
        heat: wave.mul(0.37).add(sheen.mul(0.24)).add(fine).mul(full).add(curl.mul(0.08)).add(weave).add(0.42),
        dark: smoothstep(0.8, 0.96, wave.negate()).mul(full).mul(0.5),
    }
}
