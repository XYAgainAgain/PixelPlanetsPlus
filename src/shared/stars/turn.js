import { deadAngles, deadLoop } from '../deadStar/clock.js'
import { meshAngles, starLoop } from '../star/clock.js'

export const loopOf = (entry) => (entry.type === 'deadStar' ? deadLoop : starLoop)(entry).seconds
const anglesOf = (entry, seconds) => (entry.type === 'deadStar' ? deadAngles : meshAngles)(entry, seconds / loopOf(entry))
export const createTurner = (THREE) => {
    const [up, turn, angles, spun] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(), new THREE.Euler(), new THREE.Quaternion()]
    return (rotation, entry, seconds, axis = null) => {
        const [tip, around, tilt] = anglesOf(entry, seconds)
        if (!axis) return rotation.setFromEuler(angles.set(tip, around, tilt, 'ZXY'))
        return rotation.setFromUnitVectors(up, turn.copy(axis)).multiply(spun.setFromAxisAngle(up, around))
    }
}

export const createClock = () => {
    let [shown, last] = [null, 0]
    return (seconds, calm) => {
        shown = shown === null ? seconds : calm ? shown : shown + seconds - last
        last = seconds
        return shown
    }
}
