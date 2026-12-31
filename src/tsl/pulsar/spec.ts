/* Free of three.js, so the link codec can share it */
import { RANGES, UNITS, beamLengthOf, flares, hasFlow, hertzAt, spinPosition, tubeOf, type PulsarKnobs } from '../../shared/pulsar/spec.js'

export * from '../../shared/pulsar/spec.js'

export { SHUTTER as SHUTTER_STEPS } from '../../shared/pulsar/motion.js'

// Eye to star; near, so a beam toward the viewer opens up
export const EYE = 2.8
const FIELD_REACH = 0.98

const reachOf = (length: number): number => Math.max(FIELD_REACH, length / Math.sqrt(1 - (length / EYE) ** 2) + 0.02)
// The arcs' outermost sheet
export const sweepOf = (spec: PulsarKnobs): number => { const { ring, tube } = tubeOf(spec); return ring + tube * 1.05 }
export const pulsarReach = (spec: PulsarKnobs): number => Math.max(flares(spec) ? 0 : reachOf(beamLengthOf(spec)), hasFlow(spec) ? reachOf(sweepOf(spec)) : 0)

const SPIN_STEPS = spinPosition(RANGES.spin[1])
/* Neighboring positions often round to the same rate */
export const stepHertz = (hertz: number, way: 1 | -1): number => {
    for (let position = spinPosition(hertz) + way; position >= 0 && position <= SPIN_STEPS; position += way) {
        const next = hertzAt(position)
        if (way > 0 ? next > hertz : next < hertz) return next
    }
    return hertz
}
export const showHertz = (hertz: number): string => {
    const stored = Math.round(hertz * UNITS.spin) / UNITS.spin
    const shown = stored.toLocaleString('en-US', { minimumFractionDigits: stored < 1 ? 2 : stored < 10 ? 1 : 0, maximumFractionDigits: 2 })
    return `${shown} Hz, ${Math.round(stored * 60).toLocaleString('en-US')} RPM`
}
