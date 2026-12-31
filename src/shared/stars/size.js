import { ease } from '../star/prominences/curve.js'
import { MAP_SAMPLES } from '../star/far.js'
import { samplesAcross } from '../star/numbers.js'

/* Pixels across a star's ball. The far picture holds about 81, so the trade has to end before that. */
export const BUILD = 42
export const NEARER = 66
export const FARTHER = 54
// Prominences grow in above the trade, because a far star has none
const FIRE = [66, 132]
// Below this, fine detail needs more than one sample in a pixel, and a pixel is still cheap. Near stars share it by area.
const FINE = 700
const FINE_SAMPLES = 4
// A near star smaller than this costs too little to count
const BIG = 250

export const fireShare = (across) => ease(...FIRE, across)
export const surfaceSamples = (across, crowd = 1) => (across < FINE / Math.sqrt(crowd) ? FINE_SAMPLES : 1)
export const isBig = (across) => across > BIG

const fovOf = (camera) => 2 * Math.atan(1 / camera.projectionMatrix.elements[5]) * 180 / Math.PI
export const acrossOf = (eye, camera, height) => height * camera.projectionMatrix.elements[5] / Math.sqrt(Math.max(eye.x ** 2 + eye.y ** 2 + eye.z ** 2 - 1, 1e-6))
/* The ground and the corona keep the far picture's detail in `samples`, so the two match where they trade places. */
export const sizeOf = (eye, camera, height) => {
    const across = acrossOf(eye, camera, height)
    return { across, samples: Math.max(MAP_SAMPLES, samplesAcross(eye, fovOf(camera), height)) }
}
