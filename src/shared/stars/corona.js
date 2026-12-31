import { uniform } from 'three/tsl'
import { createBandGeometry } from '../star/corona/band.js'
import { createCoronaCards, createCoronaUniforms, writeCorona } from '../star/corona/card.js'
import { card, hidingOf, veiled } from './near.js'

export const make = (THREE, part, corona, shape) => {
    const c = createCoronaUniforms()
    const [cover, bright, hiding] = [uniform(1), uniform(1), uniform(1)]
    const meshes = createCoronaCards(c, corona).map(({ position, color, refresh }, i) => {
        const mesh = card(THREE, shape('band', () => createBandGeometry(THREE)), position, veiled(color, cover, bright, i ? hiding : bright), 1 + 2 * i)
        mesh.onBeforeRender = refresh
        return mesh
    })
    return {
        meshes,
        write: (entry, { eye, samples, phase, turning, share, light }) => {
            writeCorona(c, entry, samples, phase, eye, turning)
            cover.value = share
            bright.value = light
            hiding.value = hidingOf(light)
        },
    }
}
