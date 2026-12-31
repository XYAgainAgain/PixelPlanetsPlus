import { loopOf, turnOf } from '../star/numbers.js'

const TAU = 2 * Math.PI
// The entry counts in cycles a second, and numbers.js counts in cycles a minute
const clocksOf = ({ settings: { spin, churn } }) => ({ rotation: spin * 60, churn: churn * 60 })
export const deadLoop = (entry) => loopOf(clocksOf(entry))
export const deadAngles = (entry, phase) => {
    const { tilt, tip, pivot } = entry.pose
    return [tip, turnOf({ pivot: pivot * 360 / TAU, knobs: clocksOf(entry) }, phase), -tilt]
}
