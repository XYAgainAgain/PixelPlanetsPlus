import { Fn } from 'three/tsl'
import { MAP_SAMPLES, mapDirection } from '../star/far.js'
import { createStarUniforms, starMap, writeStar } from '../star/surface.js'
import { spot } from './flat.js'

export const bakeBall = ({ sceneOf, quad }, part, looks) => {
    const s = Object.assign(createStarUniforms(), { first: part.first })
    const scene = sceneOf(quad, { name: `far ${part.key}`, fragmentNode: Fn(() => starMap(mapDirection(spot), s, ...looks))() })
    return { scene, write: (entry) => { writeStar(s, entry, MAP_SAMPLES, 0) } }
}
