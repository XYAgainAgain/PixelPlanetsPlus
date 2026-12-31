import { dot, float, length, max, sqrt, vec3 } from 'three/tsl'

/* Beloborodov 2002: 1 − cos ψ = (1 − cos α) / (1 − rs/R) */
const bent = (flat, bend) => {
    const inside = float(1.0).sub(dot(flat, flat)).toVar()
    const facing = sqrt(max(inside, 0.0)).toVar()
    const down = float(1.0).sub(float(1.0).sub(facing).mul(bend)).toVar()
    // sin ψ over the radius, with the radius divided out so the middle is safe
    const wide = sqrt(max(bend.mul(down.add(1.0)).div(facing.add(1.0)), 0.0))
    return { wide, down, facing: facing.sub(max(inside.negate(), 0.0)) }
}

export const seenPoint = (flat, bend) => {
    const { wide, down, facing } = bent(flat, bend)
    return { at: vec3(flat.mul(wide), down), facing }
}

export const seenOnBall = (direction, eye, bend) => {
    const far = length(eye).toVar()
    const axis = eye.div(far).toVar()
    // How far from the center the ray passes, across the axis: the disc's place, whatever the distance
    const flat = direction.sub(axis.mul(dot(direction, axis))).mul(far).div(length(direction.sub(eye))).toVar()
    const { wide, down, facing } = bent(flat, bend)
    // The ray reaches a near eye at a slant, so the whole arc turns by it
    const slant = flat.div(far).toVar()
    const straight = sqrt(max(float(1.0).sub(dot(slant, slant)), 0.0)).toVar()
    const swept = flat.mul(wide).toVar()
    return { at: swept.mul(straight).sub(slant.mul(down)).add(axis.mul(down.mul(straight).add(dot(swept, slant)))), facing }
}
