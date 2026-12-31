import { If, dot, float, length, max, normalize, sqrt, vec3 } from 'three/tsl'
import { drift, salted, swing } from './parts.js'

/* Mirrored in corona/band.js */
export const starBulge = (toward, seed, outline, time) => {
    const wide = swing(toward.mul(1.7).add(drift(time, 1, 0.35)), salted(seed, 90))
    const fine = swing(toward.mul(5.3).add(drift(time, -2, 0.3, 1.0)), salted(seed, 91))
    return wide.mul(0.72).add(fine.mul(0.28)).mul(outline).add(1.0)
}

export const starPoint = (direction, { seed, outline, squash, swell, time }) => {
    const flat = direction.mul(vec3(1.0, squash, 1.0)).toVar()
    return flat.mul(starBulge(normalize(flat).toVar(), seed, outline, time)).mul(swell)
}

/* An eye on the surface has no direction to it */
const aim = (to) => to.div(max(length(to), 0.0001))

export const starGain = (direction, eye, { seed, squash, outline, time }) => {
    const gain = float(1.0).toVar()
    If(outline.greaterThan(0.0), () => {
        const across = vec3(1.0, squash, 1.0)
        const far = eye.div(across).toVar()
        const back = max(length(far), 1.0).toVar()
        const ahead = aim(far).toVar()
        const aside = aim(direction.sub(ahead.mul(dot(direction, ahead))))
        // The point of the visible edge that `direction` lies toward
        const rim = ahead.div(back).add(aside.mul(sqrt(max(float(1.0).sub(float(1.0).div(back.mul(back))), 0.0))))
        const bulge = (at) => starBulge(aim(at.mul(across)).toVar(), seed, outline, time)
        gain.assign(bulge(direction).div(bulge(rim)))
    })
    return gain
}

/* The squash is undone on both, so this is the flat picture's edge distance when the eye is far off */
export const starFacing = (direction, eye, squash, gain = null) => {
    const facing = dot(direction, aim(eye.div(vec3(1.0, squash, 1.0)).sub(direction)))
    if (!gain) return max(facing, 0.0)
    return sqrt(max(float(1.0).sub(float(1.0).sub(facing.mul(facing)).mul(gain).mul(gain)), 0.0))
}
