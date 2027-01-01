import { attribute } from 'three/tsl'

const NAMES = ['fire0', 'fire1', 'fire2', 'fire3', 'fire4', 'fire5', 'fire6']
export const STRIDE = 4 * NAMES.length
// The last float tells the kinds of pieces apart. Ropes keep 0 or 1 there.
export const [CARD, BURST] = [2, 3]
export const KIND = STRIDE - 1

export const readPiece = () => NAMES.map((name) => attribute(name, 'vec4'))

/* Every kind has the same layout, so that one shader can draw them all */
export const createPieces = ({ BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute }, most, corners, index) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners.flat()), 3))
    geometry.setIndex(index)
    // Not marked dynamic: three.js uploads a dynamic buffer whole on every draw that adds no range
    const data = new InstancedInterleavedBuffer(new Float32Array(most * STRIDE), STRIDE)
    NAMES.forEach((name, i) => { geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)) })
    geometry.instanceCount = 0
    return {
        geometry,
        floats: data.array,
        send: (count, first = 0) => {
            geometry.instanceCount = count
            if (count <= first) return
            // Ranges add up until the next draw, so two calls before one both arrive
            data.addUpdateRange(first * STRIDE, (count - first) * STRIDE)
            data.needsUpdate = true
        },
    }
}
export const SQUARE = [[[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]], [0, 2, 1, 1, 2, 3]]
