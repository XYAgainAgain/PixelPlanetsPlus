import { Euler, Matrix4, Quaternion, Vector3 } from 'three/webgpu'

/* Degrees. Roll turns the picture clockwise, Pitch tips the top toward the viewer, Yaw turns the front right. Roll applies last.
   The pose store calls them Tilt, Tip, and Pivot. */
export interface Pose {
    readonly roll: number
    readonly pitch: number
    readonly yaw: number
}

const DEGREE = Math.PI / 180
const wrap = (degrees: number): number => ((degrees % 360) + 360) % 360
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

export const poseToTurn = ({ roll, pitch, yaw }: Pose): Quaternion =>
    new Quaternion().setFromAxisAngle(Z, -roll * DEGREE)
        .multiply(new Quaternion().setFromAxisAngle(X, pitch * DEGREE))
        .multiply(new Quaternion().setFromAxisAngle(Y, yaw * DEGREE))

const gap = (a: number, b: number): number => Math.abs(wrap(a - b + 180) - 180)

/* Every attitude has two slider readings; returns the one nearest `last`. Within a degree of Pitch 90 or 270, Yaw holds and Roll takes the rest. */
export const turnToPose = (turn: Quaternion, last: Pose): Pose => {
    const euler = new Euler().setFromRotationMatrix(new Matrix4().makeRotationFromQuaternion(turn), 'ZXY')
    const one: Pose = { roll: wrap(-euler.z / DEGREE), pitch: wrap(euler.x / DEGREE), yaw: wrap(euler.y / DEGREE) }
    const two: Pose = { roll: wrap(one.roll + 180), pitch: wrap(180 - one.pitch), yaw: wrap(one.yaw + 180) }
    const cost = (pose: Pose): number => gap(pose.pitch, last.pitch) * 2 + gap(pose.roll, last.roll) + gap(pose.yaw, last.yaw)
    const best = cost(one) <= cost(two) ? one : two
    if (Math.abs(Math.cos(best.pitch * DEGREE)) > Math.sin(DEGREE)) return best
    const rest = turn.clone().multiply(poseToTurn({ roll: 0, pitch: best.pitch, yaw: last.yaw }).invert())
    return { roll: wrap(-2 * Math.atan2(rest.z, rest.w) / DEGREE), pitch: best.pitch, yaw: last.yaw }
}

export const roundPose = ({ roll, pitch, yaw }: Pose): Pose =>
    ({ roll: Math.round(roll) % 360, pitch: Math.round(pitch) % 360, yaw: Math.round(yaw) % 360 })

// Quad units, turning point to surface on average
const DRAG_RADIUS = 0.42

/* Quad units, y down; `radius` is how far the grabbed surface sits from the turning point */
export const dragTurn = (dx: number, dy: number, radius = DRAG_RADIUS): Quaternion =>
    new Quaternion().setFromAxisAngle(Y, dx / radius).premultiply(new Quaternion().setFromAxisAngle(X, dy / radius))

/* Radians; turns the picture the same way as the flat types' sampled uv */
export const tiltTurn = (tilt: number): Quaternion => new Quaternion().setFromAxisAngle(Z, tilt)

/* `phase` 0–1 is one tumble; the seed's axis is fixed in the rock, so a drag or slider turns the whole tumble. */
export const tumble = (pose: Quaternion, axis: readonly [number, number, number], phase: number): Quaternion => {
    // Pointed south, so a rising phase slides the near side left, as on every type
    const main = new Vector3(...axis).multiplyScalar(axis[1] > 0 ? -1 : 1)
    const turn = pose.clone().multiply(new Quaternion().setFromAxisAngle(main, phase * 2 * Math.PI))
    // A second whole turn across the first shows every side and still closes the loop
    const across = new Vector3().crossVectors(main, Math.abs(main.y) < 0.9 ? Y : X).normalize()
    return turn.multiply(new Quaternion().setFromAxisAngle(across, phase * 2 * Math.PI))
}

/* Degrees. The planet turns the way the hand moves. `spin` is the turn about its axis, front rightward positive,
   which the caller turns into phase, so Pivot stays out of it. */
export const trackball = (
    { tilt, tip }: { tilt: number, tip: number }, dx: number, dy: number, [low, high]: readonly [number, number], radius: number,
): { tilt: number, tip: number, spin: number } => {
    const start = { roll: wrap(tilt), pitch: wrap(tip), yaw: 0 }
    const next = turnToPose(dragTurn(dx, dy, radius).multiply(poseToTurn(start)), start)
    const signed = next.pitch > 180 ? next.pitch - 360 : next.pitch
    return { tilt: next.roll, tip: Math.min(high, Math.max(low, signed)), spin: next.yaw > 180 ? next.yaw - 360 : next.yaw }
}
