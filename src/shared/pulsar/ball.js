import { abs, float, max, vec3 } from 'three/tsl'
import { swing } from './noise.js'

export const ballValue = (direction, salt, { polar, edge, pulse }, churn) => {
    const spun = (c, d) => vec3(direction.x.mul(c).sub(direction.z.mul(d)), direction.x.mul(d).add(direction.z.mul(c)), direction.y)
    const coarse = swing(spun(churn.x, churn.y).mul(2.4).add(vec3(4.0, 7.0, 8.0)), salt)
    const fine = swing(spun(churn.z, churn.w).mul(4.1).add(vec3(14.0, 9.0, 8.0)), salt)
    const cap = max(abs(polar).sub(0.72).mul(4.5), 0.0)
    return float(1.35).add(coarse.mul(0.75)).add(fine.mul(0.5)).add(cap.mul(1.6)).add(pulse.mul(1.3))
        .sub(edge.mul(edge).mul(0.6))
}
