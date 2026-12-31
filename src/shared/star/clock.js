import { fraction, loopOf } from './numbers.js'

const TAU = 2 * Math.PI
// The entry counts in cycles a second, and numbers.js counts in cycles a minute
export const knobsOf = ({ settings }) => ({ ...settings, rotation: settings.spin * 60, churn: settings.churn * 60 })
const loops = new WeakMap()
export const starLoop = (entry) => {
    let loop = loops.get(entry)
    if (!loop) loops.set(entry, loop = loopOf(knobsOf(entry)))
    return loop
}

export const meshAngles = (entry, phase) => {
    const { tilt, tip, pivot } = entry.pose
    return [tip, fraction(pivot / TAU + starLoop(entry).turns * phase) * TAU, -tilt]
}
